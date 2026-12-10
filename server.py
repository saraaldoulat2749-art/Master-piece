"""CarePlus local HTTP and authentication server. Run: python server.py"""
from contextlib import contextmanager
import argparse
import sql_auth
import subprocess
import password_recovery
import smtplib
import hashlib
import hmac
import io
import json
import re
import secrets
import sqlite3
import time
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / 'api' / 'careplus.sqlite3'
COOKIE = 'careplus_session'
TTL = 7 * 24 * 3600
SQL_SERVER = sql_auth.CONFIG.exists()


@contextmanager
def connect():
    db = sqlite3.connect(DATABASE)
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


def initialize():
    if SQL_SERVER:
        sql_auth.initialize()
        return
    DATABASE.parent.mkdir(exist_ok=True)
    with connect() as db:
        db.executescript('''
          CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
            phone TEXT NOT NULL, selected_role TEXT NOT NULL,
            salt BLOB NOT NULL, password_hash BLOB NOT NULL);
          CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
        ''')


def public_user(row):
    return dict(id=row['id'], email=row['email'], name=row['name'], phone=row['phone'],
                selectedRole=row['selected_role'], role='Customer', status='Active')


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format, *args):
        sanitized = tuple(re.sub(r'(token=)[^ &\"]+', r'\1[redacted]', str(arg)) for arg in args)
        super().log_message(format, *sanitized)

    def session_token(self):
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get('Cookie', ''))
            return cookie[COOKIE].value if COOKIE in cookie else ''
        except Exception:
            return ''

    def account(self):
        token = hashlib.sha256(self.session_token().encode()).hexdigest()
        if SQL_SERVER:
            return sql_auth.account(token, time.time())
        with connect() as db:
            row = db.execute('SELECT users.* FROM users JOIN sessions ON users.id=sessions.user_id '
                             'WHERE token_hash=? AND expires>?', (token, time.time())).fetchone()
        return public_user(row) if row else None

    def respond(self, status, value, cookie=None, javascript=False):
        body = json.dumps(value).replace('<', '\\u003c')
        if javascript:
            body = 'window.CarePlusServerAccount = ' + body + ';'
        body = body.encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/javascript' if javascript else 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Length', str(len(body)))
        if cookie:
            self.send_header('Set-Cookie', cookie)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        try:
            self.get_request()
        except (RuntimeError, subprocess.TimeoutExpired):
            self.respond(503, dict(ok=False, error='The account database is unavailable. Please try again.'))

    def get_request(self):
        path = urlsplit(self.path).path
        if path == '/api/auth/session.js':
            return self.respond(200, self.account(), javascript=True)
        if path == '/api/auth/me':
            return self.respond(200, dict(ok=True, account=self.account()))
        if path == '/':
            self.send_response(302)
            self.send_header('Location', '/views/Home/Master.html')
            self.end_headers()
            return
        super().do_GET()

    def send_head(self):
        path = Path(self.translate_path(self.path)).resolve()
        # Serve only public assets; never expose the database, source or hidden files.
        if not path.is_relative_to(ROOT / 'views') and not path.is_relative_to(ROOT / 'controllers') and not path.is_relative_to(ROOT / 'models'):
            self.send_error(404)
            return None
        if any(part.startswith('.') for part in path.relative_to(ROOT).parts) or not path.is_file():
            self.send_error(404)
            return None
        relative = path.relative_to(ROOT).as_posix().lower()
        required_role = None
        for section, role in [('admin', 'admin'), ('doctor', 'doctor'), ('nurse', 'nurse')]:
            if relative.startswith('views/' + section + '/'):
                required_role = role
        if relative.startswith('views/pharmacy/') and path.name not in ['index.html', 'results.html', 'order.html', 'order-confirmed.html', 'payment.html'] and path.suffix == '.html':
            required_role = 'pharmacy'
        if required_role:
            user = self.account()
            if not user or user['role'].lower() != required_role:
                self.send_error(403, 'Access denied for this account role')
                return None
        if path.suffix == '.html':
            body = path.read_text(encoding='utf-8').replace('<head>', '<head><script src="/api/auth/session.js"></script>', 1).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            return io.BytesIO(body)
        return super().send_head()

    def do_POST(self):
        try:
            self.post_request()
        except (RuntimeError, subprocess.TimeoutExpired):
            self.respond(503, dict(ok=False, error='The account database is unavailable. Please try again.'))

    def post_request(self):
        origin = self.headers.get('Origin')
        if origin and origin != 'http://' + self.headers.get('Host', ''):
            return self.respond(403, dict(ok=False, error='Invalid request origin.'))
        if self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
            return self.respond(415, dict(ok=False, error='JSON required.'))
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 8192:
                raise ValueError()
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError()
        except (ValueError, UnicodeError):
            return self.respond(400, dict(ok=False, error='Invalid request.'))
        path = urlsplit(self.path).path
        if path in ['/api/auth/forgot-password', '/api/auth/reset-password']:
            if not SQL_SERVER:
                return self.respond(503, dict(ok=False, error='Password recovery requires the SQL Server account service.'))
            if not password_recovery.allow_request(self.client_address[0], str(data.get('email', '')).strip().lower()):
                return self.respond(429, dict(ok=False, error='Too many requests. Please try again in 15 minutes.'))
            if path.endswith('/forgot-password'):
                email = str(data.get('email', '')).strip().lower()
                if len(email) > 254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]{2,}', email):
                    return self.respond(400, dict(ok=False, error='Enter a valid email address.'))
                token = secrets.token_urlsafe(32)
                if sql_auth.create_reset(email, hashlib.sha256(token.encode()).hexdigest(), time.time() + 1200):
                    link = f'http://127.0.0.1:{self.server.server_port}/views/log%20in/forgot-password.html?token={token}'
                    try:
                        password_recovery.deliver(email, link)
                    except (OSError, ValueError, smtplib.SMTPException):
                        return self.respond(503, dict(ok=False, error='Recovery delivery is unavailable. Please try again later.'))
                return self.respond(200, dict(ok=True, message='If this email belongs to an active account, a recovery link has been created.', localDelivery=not password_recovery.MAIL_CONFIG.exists()))
            token, password = data.get('token', ''), data.get('password', '')
            if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}', token) or not isinstance(password, str) or not 8 <= len(password) <= 128:
                return self.respond(400, dict(ok=False, error='Use a valid recovery link and a password between 8 and 128 characters.'))
            changed = sql_auth.complete_reset(hashlib.sha256(token.encode()).hexdigest(), password, time.time())
            return self.respond(200 if changed else 400, dict(ok=changed, **({} if changed else dict(error='This recovery link has expired or has already been used. Request a new link.'))))
        if path == '/api/auth/logout':
            token_hash = hashlib.sha256(self.session_token().encode()).hexdigest()
            if SQL_SERVER:
                sql_auth.logout(token_hash)
            else:
                with connect() as db:
                    db.execute('DELETE FROM sessions WHERE token_hash=?', (token_hash,))
            return self.respond(200, dict(ok=True), f'{COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0')
        if path not in ['/api/auth/register', '/api/auth/login']:
            return self.respond(404, dict(ok=False, error='Endpoint not found.'))
        email = str(data.get('email', '')).strip().lower()
        password = data.get('password', '')
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]{2,}', email) or len(email) > 254 or not isinstance(password, str) or not 8 <= len(password) <= 128:
            return self.respond(400, dict(ok=False, error='Enter a valid email and a password between 8 and 128 characters.'))
        if path.endswith('/register'):
            name, phone, role = str(data.get('name', '')).strip(), str(data.get('phone', '')).strip(), data.get('role', 'patient')
            if not 2 <= len(name) <= 120 or not re.fullmatch(r'07\d{8}', phone) or role not in ['patient', 'doctor', 'nurse', 'pharmacy']:
                return self.respond(400, dict(ok=False, error='Enter your name, a Jordanian phone number and a valid account type.'))
            if SQL_SERVER:
                result = sql_auth.register(dict(name=name, email=email, phone=phone, role=role, password=password))
                return self.respond(201 if result['ok'] else 409, result)
            salt = secrets.token_bytes(16)
            hashed = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1)
            try:
                with connect() as db:
                    db.execute('INSERT INTO users VALUES (?,?,?,?,?,?,?)', (secrets.token_hex(16), email, name, phone, role, salt, hashed))
            except sqlite3.IntegrityError:
                return self.respond(409, dict(ok=False, error='An account already uses this email address.'))
            return self.respond(201, dict(ok=True, autoLogin=False))
        if SQL_SERVER:
            token = secrets.token_urlsafe(32)
            result = sql_auth.login(email, password, hashlib.sha256(token.encode()).hexdigest(),
                hashlib.sha256(self.session_token().encode()).hexdigest(), time.time() + TTL)
            return self.respond(200 if result['ok'] else 401, result,
                f'{COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={TTL}' if result['ok'] else None)
        with connect() as db:
            row = db.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
            candidate = hashlib.scrypt(password.encode(), salt=row['salt'] if row else bytes(16), n=16384, r=8, p=1)
            if not row or not hmac.compare_digest(candidate, row['password_hash']):
                return self.respond(401, dict(ok=False, error='Incorrect email or password.'))
            token = secrets.token_urlsafe(32)
            db.execute('DELETE FROM sessions WHERE expires < ? OR token_hash=?', (time.time(), hashlib.sha256(self.session_token().encode()).hexdigest()))
            db.execute('INSERT INTO sessions VALUES (?,?,?)', (hashlib.sha256(token.encode()).hexdigest(), row['id'], int(time.time()) + TTL))
        user = public_user(row)
        role = user['selectedRole'] + '-application' if user['selectedRole'] != 'patient' else 'user'
        self.respond(200, dict(ok=True, role=role, account=user), f'{COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={TTL}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--database', type=Path, default=DATABASE)
    args = parser.parse_args()
    DATABASE = args.database
    initialize()
    print(f'CarePlus: http://127.0.0.1:{args.port}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()

