"""Isolated SQL Server + HTTP checks. Only CarePlusSystemDB_Test is permitted.

Build first to bin/contact-verification/, then run this script with Windows SQL access.
The additive schema is installed only in the test database. Disposable rows are removed.
"""
import http.cookiejar
import json
import os
from pathlib import Path
import socket
import subprocess
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
CONNECTION = 'Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True;Connect Timeout=8'
MARKER = 'contact-' + uuid.uuid4().hex[:12]
SUBMISSIONS = [str(uuid.uuid4()) for _ in range(4)]
ANNOUNCEMENT_SUBMISSION = str(uuid.uuid4())
checks = 0


def sql(query, **parameters):
    payload = json.dumps(dict(connection=CONNECTION, query="IF DB_NAME() <> N'CarePlusSystemDB_Test' THROW 50000, 'Wrong database', 1;\n" + query, parameters=parameters))
    result = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-File', str(ROOT / 'tests/support/sql-query.ps1')],
                            input=payload, text=True, encoding='utf-8', capture_output=True, timeout=40)
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return json.loads(result.stdout or '[]')


def check(condition, description):
    global checks
    if not condition:
        raise AssertionError(description)
    checks += 1


class Client:
    def __init__(self, base):
        self.base = base
        self.cookies = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}),
            urllib.request.HTTPCookieProcessor(self.cookies))

    def call(self, path, method='GET', body=None, csrf=True):
        headers = {'Accept': 'application/json'}
        if method != 'GET' and csrf:
            headers['X-CSRF-TOKEN'] = self.call('/api/auth/antiforgery')[1]['token']
        if body is not None:
            headers['Content-Type'] = 'application/json'
        request = urllib.request.Request(self.base + path, method=method, headers=headers,
            data=json.dumps(body).encode('utf-8') if body is not None else None)
        try:
            response = self.opener.open(request, timeout=35)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            raw = response.read()
            try:
                data = json.loads(raw)
            except (ValueError, UnicodeDecodeError):
                data = raw.decode('utf-8', errors='replace')
            return response.status, data

    def ok(self, path, method='GET', body=None):
        status, data = self.call(path, method, body)
        check(status == 200, f'{method} {path}: HTTP {status}')
        return data


def main():
    sql((ROOT / 'database/Contact-Messages.sql').read_text(encoding='utf-8'))
    dll = ROOT / os.environ.get('CONTACT_TEST_DLL', 'bin/contact-verification/CarePlus.Mvc.dll')
    if not dll.is_file():
        raise RuntimeError('Build bin/contact-verification/CarePlus.Mvc.dll first')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    env = dict(os.environ, ASPNETCORE_ENVIRONMENT='Testing', ASPNETCORE_URLS=base,
               ConnectionStrings__CarePlusDatabase=CONNECTION, Smtp__Username=' ')
    process = subprocess.Popen(['dotnet', str(dll)], cwd=ROOT, env=env, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    try:
        guest = Client(base)
        for _ in range(90):
            if process.poll() is not None:
                raise RuntimeError('Test host exited during startup')
            try:
                if guest.call('/api/contact/form')[0] == 200:
                    break
            except OSError:
                pass
            time.sleep(1)
        else:
            raise RuntimeError('Test host did not start')

        password = uuid.uuid4().hex + 'Aa1!'
        clients = {}
        for role in ('patient', 'other', 'admin'):
            client = Client(base)
            address = f'{MARKER}-{role}@example.test'
            client.ok('/api/auth/register', 'POST', dict(name=MARKER + ' ' + role, email=address,
                phone='0790000000', password=password, role='patient'))
            clients[role] = (client, address)
        sql("UPDATE dbo.[User] SET RoleID=(SELECT RoleID FROM dbo.[Role] WHERE RoleName='Admin') WHERE Email=@email;", email=clients['admin'][1])
        for client, address in clients.values():
            client.ok('/api/auth/login', 'POST', dict(email=address, password=password))
        patient, other, admin = (clients[key][0] for key in ('patient', 'other', 'admin'))
        announcement = dict(submissionId=ANNOUNCEMENT_SUBMISSION, titleAr=MARKER + ' إعلان', bodyAr='رسالة للزوار',
                            titleEn=MARKER + ' notice', bodyEn='A message for visitors')
        check(patient.call('/api/admin/announcements', 'POST', announcement)[0] == 403, 'only admins create announcements')
        check(admin.call('/api/admin/announcements', 'POST', announcement, csrf=False)[0] == 400, 'announcement CSRF protected')
        notice_id = admin.ok('/api/admin/announcements', 'POST', announcement)['id']
        check(admin.ok('/api/admin/announcements', 'POST', announcement)['id'] == notice_id, 'announcement creation is idempotent')
        check(not any(a['id'] == notice_id for a in guest.ok('/api/announcements')), 'draft is private')
        admin.ok(f'/api/admin/announcements/{notice_id}/publish', 'POST')
        public_notice = next(a for a in guest.ok('/api/announcements') if a['id'] == notice_id)
        check(public_notice['bodyAr'] == announcement['bodyAr'] and 'createdByUserId' not in public_notice, 'published notice is public without admin identity')
        check(admin.call(f'/api/admin/announcements/{notice_id}', 'PUT', announcement)[0] == 409, 'published notice cannot be silently edited')
        admin.ok(f'/api/admin/announcements/{notice_id}/unpublish', 'POST')
        check(not any(a['id'] == notice_id for a in guest.ok('/api/announcements')), 'hidden notice is removed from public list')
        if os.environ.get('CONTACT_BROWSER') == '1':
            admin.ok(f'/api/admin/announcements/{notice_id}/publish', 'POST')
        else:
            admin.ok(f'/api/admin/announcements/{notice_id}', 'DELETE')
        # The admin revenue report must use the payer's actual account name.
        paid = sql("SELECT p.PaymentID, u.FullName FROM dbo.Payment p LEFT JOIN dbo.[User] u ON u.UserID=p.UserID WHERE p.Status=N'Succeeded'")
        revenue = admin.ok('/api/admin/revenue')['transactions']
        names = {row['transactionId']: row['customer'] for row in revenue}
        check(all(names.get('PAY-' + str(row['PaymentID'])) == row['FullName'].strip()
                  for row in paid if row['FullName'] and row['FullName'].strip()), 'revenue shows actual payer names')
        check(guest.ok('/api/contact/form')['account'] is None, 'guest form is anonymous')
        check(patient.ok('/api/contact/form')['account']['email'] == clients['patient'][1], 'prefill uses signed-in identity')
        check(patient.call('/api/admin/contact-messages')[0] == 403, 'patient cannot manage messages')
        check(guest.call('/api/contact/mine')[0] == 401, 'guest cannot read private inbox')
        check(guest.call('/api/contact/messages', 'POST', {}, csrf=False)[0] == 400, 'CSRF rejected')
        payload = dict(submissionId=SUBMISSIONS[0], name='spoofed', email='spoofed@example.test', subject=MARKER + ' private',
                       message='<script>alert(1)</script> private text', type='Complaint', consentToPublish=True)
        check(patient.call('/api/contact/messages', 'POST', dict(payload, subject=''))[0] == 400, 'required fields rejected')
        patient.ok('/api/contact/messages', 'POST', payload)
        patient.ok('/api/contact/messages', 'POST', payload)
        check(len(sql('SELECT NotificationID FROM dbo.Notification WHERE UserID=(SELECT UserID FROM dbo.[User] WHERE Email=@email) AND Message LIKE @reference',
                      email=clients['admin'][1], reference='%' + SUBMISSIONS[0] + '%')) == 1, 'admin notification created once')
        mine = patient.ok('/api/contact/mine')
        check(len(mine) == 1, 'duplicate submission does not create a second message')
        check(other.ok('/api/contact/mine') == [], 'other user cannot read private messages')
        found = admin.ok('/api/admin/contact-messages?search=' + MARKER)['items']
        check(len(found) == 1 and found[0]['senderEmail'] == clients['patient'][1] and not found[0]['consentToPublish'], 'identity and complaint privacy enforced')
        private_id = found[0]['id']
        check(admin.call(f'/api/admin/contact-messages/{private_id}/publish', 'POST', dict(excerpt='Generic feedback', reviewed=True))[0] == 400, 'complaints cannot be published')
        admin.ok(f'/api/admin/contact-messages/{private_id}/read', 'PATCH', dict(isRead=True))
        check(admin.ok(f'/api/admin/contact-messages/{private_id}')['isRead'], 'read marker saved')
        check(other.call(f'/api/admin/contact-messages/{private_id}/read', 'PATCH', dict(isRead=False))[0] == 403, 'non-admin cannot change read state')
        admin.ok(f'/api/admin/contact-messages/{private_id}/read', 'PATCH', dict(isRead=False))
        check(not admin.ok(f'/api/admin/contact-messages/{private_id}')['isRead'], 'unread marker saved')
        admin.ok(f'/api/admin/contact-messages/{private_id}/reply', 'POST', dict(submissionId=str(uuid.uuid4()), message='Private reply'))
        check(patient.ok('/api/contact/mine')[0]['replies'][0]['body'] == 'Private reply', 'private reply delivered to owner')
        check(other.ok('/api/contact/mine') == [], 'reply remains private')
        check(any(n['Title'] == 'Contact reply' for n in sql('SELECT Title FROM dbo.Notification WHERE UserID=(SELECT UserID FROM dbo.[User] WHERE Email=@email)', email=clients['patient'][1])), 'reply notification created')
        feedback = dict(submissionId=SUBMISSIONS[1], name=MARKER + ' Guest', email=MARKER + '@example.test', subject=MARKER + ' feedback',
                        message='The service was easy to use.', type='Feedback', consentToPublish=True)
        guest.ok('/api/contact/messages', 'POST', feedback)
        guest.ok('/api/contact/messages', 'POST', dict(feedback, submissionId=SUBMISSIONS[2], subject=MARKER + ' no-consent', consentToPublish=False))
        rows = admin.ok('/api/admin/contact-messages?search=' + MARKER + '&type=Feedback')['items']
        check(len(rows) == 2, 'type and search filters work')
        consent_id = next(row['id'] for row in rows if row['consentToPublish'])
        no_consent_id = next(row['id'] for row in rows if not row['consentToPublish'])
        if os.environ.get('CONTACT_BROWSER') == '1':
            cookie = next(c for c in admin.cookies if c.name == 'CarePlus.Mvc.Session')
            subprocess.run(['node', str(ROOT / 'tests/contact-browser.mjs')], cwd=ROOT, check=True,
                timeout=90, env=dict(os.environ, CONTACT_BROWSER_BASE=base, CONTACT_BROWSER_COOKIE=cookie.value))
            admin.ok(f'/api/admin/announcements/{notice_id}/unpublish', 'POST')
            admin.ok(f'/api/admin/announcements/{notice_id}', 'DELETE')
        check(admin.call(f'/api/admin/contact-messages/{no_consent_id}/publish', 'POST', dict(excerpt='A useful service.', reviewed=True))[0] == 400, 'publication requires consent')
        check(admin.call(f'/api/admin/contact-messages/{consent_id}/publish', 'POST', dict(excerpt='Contact me at test@example.test', reviewed=True))[0] == 400, 'identifiers rejected')
        check(admin.call(f'/api/admin/contact-messages/{consent_id}/publish', 'POST', dict(excerpt='The service was easy to use.', reviewed=False))[0] == 400, 'review required')
        admin.ok(f'/api/admin/contact-messages/{consent_id}/publish', 'POST', dict(excerpt='The service was easy to use.', reviewed=True))
        public = guest.ok('/api/contact/feedback')
        check(any(row['excerpt'] == 'The service was easy to use.' for row in public) and all(set(row) == {'excerpt', 'publishedAt'} for row in public), 'public response contains only reviewed excerpts')
        admin.ok(f'/api/admin/contact-messages/{consent_id}/unpublish', 'POST')
        check(not any(row['excerpt'] == 'The service was easy to use.' for row in guest.ok('/api/contact/feedback')), 'unpublish removes public excerpt')
        admin.ok(f'/api/admin/contact-messages/{consent_id}/reply', 'POST', dict(submissionId=str(uuid.uuid4()), message='Guest reply'))
        detail = admin.ok(f'/api/admin/contact-messages/{consent_id}')
        check(detail['replies'][0]['deliveryStatus'] == 'Failed', 'unconfigured email delivery reported safely')
        admin.ok(f'/api/admin/contact-messages/{consent_id}', 'DELETE')
        check(admin.call(f'/api/admin/contact-messages/{consent_id}')[0] == 404, 'delete removes message')
        check(guest.call('/Contact/index.html')[0] == 200 and admin.call('/Admin/ContactMessages/index.html')[0] == 200, 'both pages render')
        print(f'PASS: {checks} contact SQL and HTTP integration checks')
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        # Delete only records tied to this run's random IDs or email addresses.
        params = {f's{i}': value for i, value in enumerate(SUBMISSIONS)}
        params['pattern'] = MARKER + '-%@example.test'
        params['announcement'] = ANNOUNCEMENT_SUBMISSION
        ids = ','.join(f'CONVERT(uniqueidentifier,@s{i})' for i in range(len(SUBMISSIONS)))
        cleanup = f"""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DELETE FROM dbo.Notification WHERE Message LIKE '%' + @s0 + '%' OR Message LIKE '%' + @s1 + '%' OR Message LIKE '%' + @s2 + '%' OR Message LIKE '%' + @s3 + '%';
          DELETE FROM dbo.ContactMessage WHERE SubmissionId IN ({ids});
          DECLARE @users TABLE (id int); INSERT @users SELECT UserID FROM dbo.[User] WHERE Email LIKE @pattern;
          DELETE FROM dbo.ActivityLog WHERE ActorUserID IN (SELECT id FROM @users) AND TargetType=N'PublicAnnouncement';
          DELETE FROM dbo.PublicAnnouncement WHERE SubmissionId=CONVERT(uniqueidentifier,@announcement);
          DELETE FROM dbo.Notification WHERE UserID IN (SELECT id FROM @users);
          DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT id FROM @users);
          DELETE FROM dbo.CarePlusUserState WHERE UserID IN (SELECT id FROM @users);
          DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN (SELECT id FROM @users);
          DELETE FROM dbo.[User] WHERE UserID IN (SELECT id FROM @users); COMMIT;"""
        sql(cleanup, **params)


if __name__ == '__main__':
    main()
