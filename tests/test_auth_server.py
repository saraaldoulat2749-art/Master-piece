import http.cookiejar
import json
import sys
import secrets
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPCookieProcessor

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class AuthenticationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.SQL_SERVER = False
        server.DATABASE = Path(__file__).resolve().parents[1] / 'api' / ('test-' + secrets.token_hex(8) + '.sqlite3')
        server.initialize()
        cls.http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        cls.url = f'http://127.0.0.1:{cls.http.server_port}'
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        server.DATABASE.unlink()

    def test_account_lifecycle(self):
        jar = http.cookiejar.CookieJar()
        client = build_opener(HTTPCookieProcessor(jar))

        def call(path, data=None, origin=None):
            headers = {'Content-Type': 'application/json'}
            if origin:
                headers['Origin'] = origin
            request = Request(self.url + path, data=json.dumps(data).encode() if data is not None else None, headers=headers)
            try:
                response = client.open(request)
            except HTTPError as error:
                response = error
            return response.status, response.read(), response.headers

        user = dict(name='Test Customer', email='test@example.com', phone='0791234567', password='Testing-1234', role='patient')
        self.assertEqual(call('/api/auth/register', {**user, 'role': 'admin'})[0], 400)
        self.assertEqual(call('/api/auth/register', user)[0], 201)
        self.assertEqual(call('/api/auth/register', user)[0], 409)
        self.assertEqual(call('/api/auth/login', {**user, 'password': 'wrong-password'})[0], 401)
        status, body, headers = call('/api/auth/login', user)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)['role'], 'user')
        self.assertIn('HttpOnly', headers['Set-Cookie'])
        self.assertNotIn('password', body.decode())
        self.assertEqual(json.loads(call('/api/auth/me')[1])['account']['email'], user['email'])
        self.assertIn(b'CarePlusServerAccount', call('/api/auth/session.js')[1])
        self.assertIn(b'/api/auth/session.js', call('/views/Profile/index.html')[1])
        self.assertEqual(call('/api/careplus.sqlite3')[0], 404)
        self.assertEqual(call('/.git/config')[0], 404)
        self.assertEqual(call('/api/auth/logout', {}, 'https://other.example')[0], 403)
        server.initialize()  # Reopening the database must retain accounts and sessions.
        self.assertIsNotNone(json.loads(call('/api/auth/me')[1])['account'])
        self.assertEqual(call('/api/auth/logout', {})[0], 200)
        self.assertIsNone(json.loads(call('/api/auth/me')[1])['account'])
        self.assertEqual(call('/api/auth/login', user)[0], 200)
        with server.connect() as db:
            db.execute('UPDATE sessions SET expires=0')
            row = db.execute('SELECT password_hash FROM users').fetchone()
            self.assertNotEqual(row['password_hash'], user['password'].encode())
        self.assertIsNone(json.loads(call('/api/auth/me')[1])['account'])


if __name__ == '__main__':
    unittest.main()
