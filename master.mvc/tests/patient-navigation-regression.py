"""Browser regression for patient navigation. Only disposable test-DB accounts are used."""
import json
import os
from pathlib import Path
import runpy
import socket
import subprocess
import time
import uuid

helpers = runpy.run_path(str(Path(__file__).with_name('contact-integration.py')))
root, sql, Client = helpers['ROOT'], helpers['sql'], helpers['Client']
marker = 'patient-nav-' + uuid.uuid4().hex
emails = [f'{marker}-{n}@example.test' for n in range(2)]
password = uuid.uuid4().hex + 'Aa1!'
host = root / os.environ.get('NAV_TEST_DLL', 'bin/nav-fix-verified/CarePlus.Mvc.dll')
if not host.exists():
    raise RuntimeError('Build the test host first')
with socket.socket() as sock:
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
base = f'http://127.0.0.1:{port}'
env = dict(os.environ, ASPNETCORE_ENVIRONMENT='Testing', ASPNETCORE_URLS=base,
           ConnectionStrings__CarePlusDatabase=helpers['CONNECTION'])
process = subprocess.Popen(['dotnet', str(host)], cwd=root, env=env, stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
try:
    guest = Client(base)
    for _ in range(90):
        if process.poll() is not None:
            raise RuntimeError('Test host exited')
        try:
            if guest.call('/api/auth/antiforgery')[0] == 200:
                break
        except OSError:
            pass
        time.sleep(1)
    else:
        raise RuntimeError('Test host did not start')
    for email in emails:
        Client(base).ok('/api/auth/register', 'POST', dict(name='Navigation test', email=email,
            phone='0790000000', password=password, role='patient'))
    # Reproduce stale onboarding metadata on an otherwise active patient account.
    sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
        INSERT dbo.CarePlusUserProfile(UserID,Details)
        SELECT UserID,N'{"selectedRole":"doctor"}' FROM dbo.[User] WHERE Email=@stale;
        INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt)
        SELECT UserID,@marker,10,'Pending','Not Started',SYSUTCDATETIME() FROM dbo.[User]
        WHERE Email IN (@normal,@stale);
        INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
        SELECT o.PatientUserId,'Store order updated',
          'Your store order is now Pending. [[nabda:Store:' + CONVERT(varchar(20),o.StoreOrderId) + ']]',0,SYSUTCDATETIME()
        FROM dbo.StoreOrder o WHERE o.DeliveryAddressSnapshot=@marker; COMMIT;""",
        normal=emails[0], stale=emails[1], marker=marker)
    subprocess.run(['node', str(root / 'tests/patient-navigation-browser.mjs')],
        input=json.dumps(dict(base=base, emails=emails, password=password)), text=True, encoding='utf-8',
        cwd=root, check=True, timeout=180)
    read = sql("""SELECT COUNT(*) AS count FROM dbo.Notification n JOIN dbo.[User] u ON u.UserID=n.UserID
        WHERE u.Email IN (@normal,@stale) AND n.Title='Store order updated' AND n.IsRead=1""",
        normal=emails[0], stale=emails[1])
    if read[0]['count'] != 2:
        raise AssertionError('Notification read status was not persisted')
    print('PASS notification read status persisted for both accounts')
finally:
    process.terminate()
    try:
        process.wait(timeout=15)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()
    sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
        DECLARE @ids TABLE(id int); INSERT @ids SELECT UserID FROM dbo.[User] WHERE Email IN (@normal,@stale);
        DELETE FROM dbo.Notification WHERE UserID IN (SELECT id FROM @ids);
        DELETE FROM dbo.StoreOrder WHERE PatientUserId IN (SELECT id FROM @ids) AND DeliveryAddressSnapshot=@marker;
        DELETE FROM dbo.CarePlusUserState WHERE UserID IN (SELECT id FROM @ids);
        DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT id FROM @ids);
        DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN (SELECT id FROM @ids);
        DELETE FROM dbo.[User] WHERE UserID IN (SELECT id FROM @ids); COMMIT;""",
        normal=emails[0], stale=emails[1], marker=marker)
