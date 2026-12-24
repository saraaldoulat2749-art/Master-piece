"""Care details and pharmacy email checks against the guarded, isolated SQL test DB."""
import os
import runpy
import socket
import subprocess
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

helpers = runpy.run_path(str(Path(__file__).with_name('contact-integration.py')))
root, sql, Client = helpers['ROOT'], helpers['sql'], helpers['Client']
marker = 'care-detail-' + uuid.uuid4().hex
emails = {role: f'{marker}-{role}@example.test' for role in ('patient', 'nurse', 'admin', 'pharmacy')}
password = uuid.uuid4().hex + 'Aa1!'


def check(value, message):
    if not value:
        raise AssertionError(message)
    print('PASS', message, flush=True)


def main():
    check(sql('SELECT DB_NAME() db')[0]['db'] == 'CarePlusSystemDB_Test', 'test database guard')
    sql((root / 'database/CareRequestDetails.sql').read_text(encoding='utf-8'))
    dll = root / os.environ.get('CARE_DETAILS_TEST_DLL', '.tmp/care-admin-check/CarePlus.Mvc.dll')
    if not dll.is_file():
        raise RuntimeError('Build the application to the test output directory first.')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    env = dict(os.environ, ASPNETCORE_ENVIRONMENT='Testing', ASPNETCORE_URLS=base,
               ConnectionStrings__CarePlusDatabase=helpers['CONNECTION'], Smtp__Username=' ')
    process = subprocess.Popen(['dotnet', str(dll)], cwd=root, env=env,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                               creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    params = dict(marker=marker, pattern=marker + '-%', **emails)
    try:
        guest = Client(base)
        for _ in range(60):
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
        patient = Client(base)
        patient.ok('/api/auth/register', 'POST', dict(name=marker, email=emails['patient'],
                   phone='0790000000', password=password, role='patient'))
        patient.ok('/api/auth/login', 'POST', dict(email=emails['patient'], password=password))
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive)
          SELECT r.RoleID,@marker+' '+v.role,v.email,u.PasswordHash,'0790000000',1
          FROM (VALUES (@nurse,'Nurse'),(@admin,'Admin'),(@pharmacy,'Pharmacy')) v(email,role)
          JOIN dbo.[Role] r ON r.RoleName=v.role CROSS JOIN dbo.[User] u WHERE u.Email=@patient;
          INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,LicenseNumber,LicenseExpiresAt,CreatedAt)
          SELECT UserID,RoleID,'Approved','TEST',DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),SYSUTCDATETIME()
          FROM dbo.[User] WHERE Email IN (@nurse,@pharmacy);
          INSERT dbo.NurseProfile(UserID,ServiceArea,HourlyRate,IsAvailable)
          SELECT UserID,'Amman',20,1 FROM dbo.[User] WHERE Email=@nurse;
          INSERT dbo.NurseSchedule(NurseID,DayOfWeek,StartTime,EndTime)
          SELECT n.NurseID,1,'09:00','17:00' FROM dbo.NurseProfile n JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.Email=@nurse;
          INSERT dbo.Pharmacy(UserID,PharmacyName,AddressText,IsOpen,IsActive)
          SELECT UserID,@marker,'Test address',1,1 FROM dbo.[User] WHERE Email=@pharmacy;
          INSERT dbo.PharmacyOrder(PatientUserID,PharmacyID,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt)
          SELECT u.UserID,p.PharmacyID,'Test address',15,'Pending','Not Started',SYSUTCDATETIME()
          FROM dbo.[User] u CROSS JOIN dbo.Pharmacy p JOIN dbo.[User] pu ON pu.UserID=p.UserID
          WHERE u.Email=@patient AND pu.Email=@pharmacy;
          COMMIT;""", **params)
        nurse, admin = Client(base), Client(base)
        nurse.ok('/api/auth/login', 'POST', dict(email=emails['nurse'], password=password))
        admin.ok('/api/auth/login', 'POST', dict(email=emails['admin'], password=password))
        services = sql("SELECT CareServiceID id FROM dbo.CareService WHERE ServiceName IN ('Home Nursing Visit','Companion Care Visit') AND IsActive=1")
        check(len(services) >= 2, 'care services available')
        nurse.ok('/api/nurses/me/services', 'PUT', [row['id'] for row in services])
        status, inbox = admin.call('/Admin/ContactMessages/Index')
        check(status == 200 and isinstance(inbox, str) and 'New announcement' not in inbox and
              'Public announcements' not in inbox, 'admin contact page has no announcements panel')
        nurse_id = sql('SELECT n.NurseID id FROM dbo.NurseProfile n JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.Email=@nurse', nurse=emails['nurse'])[0]['id']
        day = datetime.now(timezone(timedelta(hours=3))).date() + timedelta(days=1)
        while day.weekday() != 0:
            day += timedelta(days=1)
        data = dict(assignedNurseId=nurse_id, service='Hospital companion', date=str(day), time='10:00', duration=1,
                    elderlyName='Test recipient', address='Test pickup address', client='Test family contact',
                    phone='0791234567', email='contact@example.test', city='Amman', area='Test area',
                    pickupType="Another address", pickupAddress='Test pickup address', destination='Test clinic',
                    destinationType='Medical clinic', tripOption='roundtrip', waitAppointment='Yes',
                    insideFacility='No', notes='Call on arrival', tasks=['Meal preparation'])
        created = patient.ok('/api/user/records/careRequests', 'POST', data)['record']
        saved = sql('SELECT DetailsJson details FROM dbo.CareRequest WHERE CareRequestID=@id', id=int(created['id']))[0]
        import json
        details = json.loads(saved['details'])
        check(details['contactEmail'] == data['email'] and details['tasks'] == data['tasks'] and
              details['destination'] == data['destination'] and details['notes'] == data['notes'], 'care details persisted')
        snapshot = admin.ok('/api/user/bootstrap')
        row = next(r for r in snapshot['careRequests'] if r['id'] == created['id'])
        check(row['requestDetails'] == details and row['assignedNurseName'], 'admin receives care details and nurse')
        order = next(r for r in snapshot['orders'] if r.get('source') == 'pharmacy-order' and r.get('customerEmail') == emails['patient'])
        check(order['customerEmail'] == emails['patient'], 'admin receives pharmacy customer email')
        patient_snapshot = patient.ok('/api/user/bootstrap')
        check(not any(r.get('customerEmail') for r in patient_snapshot['orders'] if r.get('source') == 'pharmacy-order'),
              'pharmacy email remains admin-only')
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DECLARE @u TABLE(id int PRIMARY KEY); INSERT @u SELECT UserID FROM dbo.[User] WHERE Email LIKE @pattern;
          DELETE v FROM dbo.CareVisit v JOIN dbo.CareAssignment a ON a.AssignmentID=v.AssignmentID JOIN dbo.CareRequest c ON c.CareRequestID=a.CareRequestID WHERE c.PatientUserID IN (SELECT id FROM @u);
          DELETE a FROM dbo.CareAssignment a JOIN dbo.CareRequest c ON c.CareRequestID=a.CareRequestID WHERE c.PatientUserID IN (SELECT id FROM @u);
          DELETE FROM dbo.CareRequest WHERE PatientUserID IN (SELECT id FROM @u);
          DELETE FROM dbo.PharmacyOrder WHERE PatientUserID IN (SELECT id FROM @u);
          DELETE s FROM dbo.NurseSchedule s JOIN dbo.NurseProfile n ON n.NurseID=s.NurseID WHERE n.UserID IN (SELECT id FROM @u);
          DELETE FROM dbo.NurseProfile WHERE UserID IN (SELECT id FROM @u);
          DELETE FROM dbo.Pharmacy WHERE UserID IN (SELECT id FROM @u);
          DELETE FROM dbo.ProfessionalApplication WHERE UserID IN (SELECT id FROM @u);
          DELETE FROM dbo.ActivityLog WHERE ActorUserID IN (SELECT id FROM @u);
          DELETE FROM dbo.Notification WHERE UserID IN (SELECT id FROM @u);
          DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT id FROM @u);
          DELETE FROM dbo.CarePlusUserState WHERE UserID IN (SELECT id FROM @u);
          DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN (SELECT id FROM @u);
          DELETE FROM dbo.[User] WHERE UserID IN (SELECT id FROM @u); COMMIT;""", pattern=marker+'-%')


if __name__ == '__main__':
    main()
