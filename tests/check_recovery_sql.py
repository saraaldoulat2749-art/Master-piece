"""Explicit live integration check using one temporary SQL Server account."""
import hashlib
import json
import secrets
import sys
import threading
import time
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPCookieProcessor, ProxyHandler

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
import sql_auth


def main():
    server.SQL_SERVER = True
    server.initialize()
    email = f'recovery-check-{secrets.token_hex(8)}@example.test'
    password = secrets.token_urlsafe(18)
    new_password = secrets.token_urlsafe(18)
    sql_auth.register(dict(name='Recovery Integration Check', email=email, phone='0790000000', role='patient', password=password))
    http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
    threading.Thread(target=http.serve_forever, daemon=True).start()
    client = build_opener(ProxyHandler({}), HTTPCookieProcessor())
    base = f'http://127.0.0.1:{http.server_port}'

    def call(path, data=None):
        req = Request(base + path, data=json.dumps(data).encode() if data is not None else None,
                      headers={'Content-Type': 'application/json'})
        try:
            response = client.open(req)
        except HTTPError as error:
            response = error
        return response.status, json.loads(response.read())

    try:
        assert call('/api/auth/login', dict(email=email, password=password))[0] == 200
        links = []
        with patch.object(server.password_recovery, 'deliver', side_effect=lambda recipient, link: links.append(link)):
            first = call('/api/auth/forgot-password', dict(email=email))
            unknown = call('/api/auth/forgot-password', dict(email='missing-' + email))
        assert first == unknown and len(links) == 1
        token = links[0].split('token=')[1]
        assert call('/api/auth/reset-password', dict(token=token, password='short'))[0] == 400
        assert call('/api/auth/reset-password', dict(token=token, password=new_password))[0] == 200
        assert call('/api/auth/me')[1]['account'] is None
        assert call('/api/auth/login', dict(email=email, password=password))[0] == 401
        assert call('/api/auth/login', dict(email=email, password=new_password))[0] == 200
        assert call('/api/auth/reset-password', dict(token=token, password=password))[0] == 400
        expired = secrets.token_urlsafe(32)
        sql_auth.create_reset(email, hashlib.sha256(expired.encode()).hexdigest(), time.time() - 1)
        assert not sql_auth.complete_reset(hashlib.sha256(expired.encode()).hexdigest(), password, time.time())
        print('PASS: reset, new login, old-password rejection, session revocation, replay rejection, expiry and generic response.')
    finally:
        http.shutdown()
        http.server_close()
        sql_auth.query('''DECLARE @user INT=(SELECT UserID FROM dbo.[User] WHERE Email=@email);
          DELETE FROM dbo.CarePlusWebSession WHERE UserID=@user;
          DELETE FROM dbo.CarePlusPasswordReset WHERE UserID=@user;
          DELETE FROM dbo.[User] WHERE UserID=@user;''', email=email)


if __name__ == '__main__':
    main()
