"""Check rendered admin sidebars using a disposable CarePlusSystemDB_Test account."""
import html
import os
from pathlib import Path
import runpy
import socket
import subprocess
import time
import uuid

helpers = runpy.run_path(str(Path(__file__).with_name('contact-integration.py')))
Client, sql, root = helpers['Client'], helpers['sql'], helpers['ROOT']
email = 'sidebar-' + uuid.uuid4().hex + '@example.test'
password = uuid.uuid4().hex + 'Aa1!'
with socket.socket() as sock:
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
base = f'http://127.0.0.1:{port}'
env = dict(os.environ, ASPNETCORE_ENVIRONMENT='Testing', ASPNETCORE_URLS=base,
           ConnectionStrings__CarePlusDatabase=helpers['CONNECTION'], Smtp__Username=' ')
process = subprocess.Popen(['dotnet', str(root / 'bin/sidebar-stable-verification/CarePlus.Mvc.dll')],
    cwd=root, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
try:
    client = Client(base)
    for _ in range(90):
        try:
            if client.call('/api/contact/form')[0] == 200:
                break
        except OSError:
            pass
        if process.poll() is not None:
            raise RuntimeError('Test host exited')
        time.sleep(1)
    else:
        raise RuntimeError('Test host did not start')
    client.ok('/api/auth/register', 'POST', dict(name='Sidebar test', email=email, phone='0790000000', password=password, role='patient'))
    sql("UPDATE dbo.[User] SET RoleID=(SELECT RoleID FROM dbo.[Role] WHERE RoleName='Admin') WHERE Email=@email", email=email)
    client.ok('/api/auth/login', 'POST', dict(email=email, password=password))
    pages = ['index.html', 'Users/index.html', 'Doctors/index.html', 'Pharmacies/index.html', 'Nurses/index.html',
             'Appointments/index.html', 'Orders/index.html', 'CareRequests/index.html', 'Products/index.html',
             'Revenue/index.html', 'ContactMessages/index.html', 'Commissions/index.html', 'Pharmacies/profile.html']
    for lang in ['en', 'ar']:
        for page in pages:
            status, source = client.call('/Admin/' + page + '?culture=' + lang + '&ui-culture=' + lang)
            assert status == 200, (lang, page, status)
            source = html.unescape(source)
            sidebar = source.split('data-admin-sidebar', 1)[1].split('</nav>', 1)[0]
            assert sidebar.count('<a ') == 11 and 'nabda-language-switcher' not in sidebar, (lang, page)
            assert ('المتجر الطبي' if lang == 'ar' else 'Medical Store') in sidebar, (lang, page)
        print(f'PASS: {lang} {len(pages)} authenticated admin sidebars')
finally:
    process.terminate()
    try:
        process.wait(timeout=15)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()
    sql('''SET XACT_ABORT ON; BEGIN TRANSACTION; DECLARE @users TABLE (id int);
      INSERT @users SELECT UserID FROM dbo.[User] WHERE Email=@email;
      DELETE FROM dbo.Notification WHERE UserID IN (SELECT id FROM @users);
      DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT id FROM @users);
      DELETE FROM dbo.CarePlusUserState WHERE UserID IN (SELECT id FROM @users);
      DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN (SELECT id FROM @users);
      DELETE FROM dbo.[User] WHERE UserID IN (SELECT id FROM @users); COMMIT;''', email=email)
