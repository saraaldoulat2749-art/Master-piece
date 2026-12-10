"""Password reset delivery. Local links stay outside the public asset directories."""
import json
import smtplib
import ssl
import threading
import time
from email.message import EmailMessage
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MAIL_CONFIG = ROOT / 'api' / 'smtp.local.json'
OUTBOX = ROOT / 'api' / 'reset-links.local.txt'
_attempts = {}
_lock = threading.Lock()


def allow_request(address, email):
    now = time.monotonic()
    with _lock:
        for key in list(_attempts):
            _attempts[key] = [at for at in _attempts[key] if now - at < 900]
            if not _attempts[key]:
                del _attempts[key]
        keys = [('ip', address), ('email', email)]
        if any(len(_attempts.get(key, [])) >= 5 for key in keys):
            return False
        for key in keys:
            _attempts.setdefault(key, []).append(now)
        return True


def deliver(email, link):
    if not MAIL_CONFIG.exists():
        with _lock, OUTBOX.open('a', encoding='utf-8') as output:
            output.write(f'{email}\n{link}\nExpires in 20 minutes.\n\n')
        return
    settings = json.loads(MAIL_CONFIG.read_text(encoding='utf-8-sig'))
    message = EmailMessage()
    message['Subject'] = 'Reset your CarePlus password'
    message['From'] = settings['from']
    message['To'] = email
    message.set_content(f'Use this link to reset your password within 20 minutes:\n{link}\n\nIf you did not request this, ignore this email.')
    with smtplib.SMTP(settings['host'], settings.get('port', 587), timeout=15) as client:
        client.starttls(context=ssl.create_default_context())
        client.login(settings['username'], settings['password'])
        client.send_message(message)
