"""SQL + HTTP integration checks. Creates and removes uniquely named fixtures in CarePlusSystemDB_Test only."""
import json, os, runpy, socket, subprocess, time, uuid, urllib.request, urllib.error
from pathlib import Path

h=runpy.run_path(str(Path(__file__).with_name('contact-integration.py')))
sql, Client, root = h['sql'], h['Client'], h['ROOT']
marker='report-'+uuid.uuid4().hex
password=uuid.uuid4().hex+'Aa1!'
emails={r:marker+'-'+r+'@example.test' for r in ['patient','doctor','nurse','pharmacy','admin','draft']}
checks=0
def check(value, name):
    global checks
    if not value: raise AssertionError(name)
    checks+=1
    print('PASS',name,flush=True)

def main():
    dll=Path(os.environ.get('REPORT_TEST_DLL',str(Path(os.environ['TEMP'])/'nabda-report-checks/CarePlus.Mvc.dll')))
    if not dll.is_file(): raise RuntimeError('Build report test project first')
    # The shared SQL helper independently checks DB_NAME() before every query.
    check(sql('SELECT DB_NAME() AS db')[0]['db']=='CarePlusSystemDB_Test','test database guard')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
    base=f'http://127.0.0.1:{port}'
    env=dict(os.environ,ASPNETCORE_ENVIRONMENT='Testing',ASPNETCORE_URLS=base,
             ConnectionStrings__CarePlusDatabase=h['CONNECTION'],Logging__LogLevel__Default='Error',Smtp__Username=' ')
    process=subprocess.Popen(['dotnet',str(dll)],cwd=root,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                             creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    params=dict(pattern=marker+'-%',patient=emails['patient'],doctor=emails['doctor'],nurse=emails['nurse'],
                pharmacy=emails['pharmacy'],admin=emails['admin'],draft=emails['draft'],marker=marker)
    try:
        guest=Client(base)
        for _ in range(90):
            if process.poll() is not None: raise RuntimeError('Host exited')
            try:
                if guest.call('/api/auth/antiforgery')[0]==200: break
            except OSError: pass
            time.sleep(1)
        else: raise RuntimeError('Host startup timeout')
        guest.ok('/api/auth/register','POST',dict(name=marker+' patient',email=emails['patient'],phone='0790000000',password=password,role='patient'))
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
        INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive,CreatedAt)
        SELECT r.RoleID,@marker+' '+v.label,v.email,u.PasswordHash,'0790000000',1,SYSUTCDATETIME()
        FROM (VALUES (@doctor,'Doctor','doctor'),(@nurse,'Nurse','nurse'),(@pharmacy,'Pharmacy','pharmacy'),
          (@admin,'Admin','admin'),(@draft,'Patient','draft')) v(email,roleName,label)
        JOIN dbo.[Role] r ON r.RoleName=v.roleName CROSS JOIN dbo.[User] u WHERE u.Email=@patient;
        UPDATE dbo.[User] SET IsActive=0 WHERE Email=@draft;
        INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,CreatedAt)
        SELECT UserID,RoleID,'Approved',SYSUTCDATETIME() FROM dbo.[User] WHERE Email IN (@doctor,@nurse,@pharmacy);
        INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,CreatedAt)
        SELECT u.UserID,r.RoleID,'Pending Verification',SYSUTCDATETIME() FROM dbo.[User] u
        CROSS JOIN dbo.[Role] r WHERE u.Email=@draft AND r.RoleName='Doctor';
        INSERT dbo.Specialty(SpecialtyName) VALUES (@marker);
        INSERT dbo.DoctorProfile(UserID,SpecialtyID,ClinicName,ClinicAddress,ConsultationFee,IsAvailable)
        SELECT u.UserID,s.SpecialtyID,@marker,'Test clinic',30,1 FROM dbo.[User] u CROSS JOIN dbo.Specialty s
        WHERE u.Email=@doctor AND s.SpecialtyName=@marker;
        INSERT dbo.NurseProfile(UserID,ServiceArea,HourlyRate,IsAvailable)
        SELECT UserID,'Test area',20,1 FROM dbo.[User] WHERE Email=@nurse;
        INSERT dbo.Pharmacy(UserID,PharmacyName,AddressText,IsOpen,IsActive)
        SELECT UserID,@marker,'Test address',1,1 FROM dbo.[User] WHERE Email=@pharmacy;
        INSERT dbo.CareService(ServiceName,IsActive) VALUES (@marker,1);
        INSERT dbo.Appointment(PatientUserID,DoctorID,StartsAt,EndsAt,ConsultationFee,DepositAmount,Status,CreatedAt)
        SELECT u.UserID,d.DoctorID,DATEADD(hour,3,SYSUTCDATETIME()),DATEADD(minute,30,DATEADD(hour,3,SYSUTCDATETIME())),30,6,'Completed',SYSUTCDATETIME()
        FROM dbo.[User] u CROSS JOIN dbo.DoctorProfile d JOIN dbo.[User] du ON du.UserID=d.UserID
        WHERE u.Email=@patient AND du.Email=@doctor;
        INSERT dbo.CareRequest(PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,ElderlyName,PreferredStartAt,DurationHours,QuotedTotal,Status,CreatedAt)
        SELECT u.UserID,s.CareServiceID,n.NurseID,'Test','Test',DATEADD(hour,3,SYSUTCDATETIME()),2,40,'Completed',SYSUTCDATETIME()
        FROM dbo.[User] u CROSS JOIN dbo.CareService s CROSS JOIN dbo.NurseProfile n JOIN dbo.[User] nu ON nu.UserID=n.UserID
        WHERE u.Email=@patient AND s.ServiceName=@marker AND nu.Email=@nurse;
        INSERT dbo.PharmacyOrder(PatientUserID,PharmacyID,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt)
        SELECT u.UserID,p.PharmacyID,'Test',15,'Completed','Delivered',SYSUTCDATETIME()
        FROM dbo.[User] u CROSS JOIN dbo.Pharmacy p JOIN dbo.[User] pu ON pu.UserID=p.UserID WHERE u.Email=@patient AND pu.Email=@pharmacy;
        INSERT dbo.Medicine(MedicineName,IsActive) VALUES (@marker,1);
        INSERT dbo.PharmacyMedicine(PharmacyID,MedicineID,UnitPrice,IsListed)
        SELECT p.PharmacyID,m.MedicineID,5,1 FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID
        CROSS JOIN dbo.Medicine m WHERE u.Email=@pharmacy AND m.MedicineName=@marker;
        INSERT dbo.InventoryBatch(PharmacyMedicineID,BatchNumber,ExpiresAt,QuantityAvailable)
        SELECT pm.PharmacyMedicineID,LEFT(@marker,16),DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),7
        FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID WHERE m.MedicineName=@marker;
        INSERT dbo.PharmacyOrderItem(PharmacyOrderID,PharmacyMedicineID,Quantity,UnitPriceAtOrder)
        SELECT o.PharmacyOrderID,pm.PharmacyMedicineID,3,5 FROM dbo.PharmacyOrder o
        JOIN dbo.Pharmacy p ON p.PharmacyID=o.PharmacyID JOIN dbo.[User] u ON u.UserID=p.UserID
        JOIN dbo.PharmacyMedicine pm ON pm.PharmacyID=p.PharmacyID JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID
        WHERE u.Email=@pharmacy AND m.MedicineName=@marker;
        INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt)
        SELECT UserID,'Test',10,'Completed','Delivered',SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@patient;
        INSERT dbo.Payment(UserID,AppointmentID,Amount,Status,PaidAt,CreatedAt)
        SELECT a.PatientUserID,a.AppointmentID,30,'Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()
        FROM dbo.Appointment a JOIN dbo.[User] u ON u.UserID=a.PatientUserID WHERE u.Email=@patient;
        INSERT dbo.Payment(UserID,CareRequestID,Amount,Status,PaidAt,CreatedAt)
        SELECT c.PatientUserID,c.CareRequestID,40,'Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()
        FROM dbo.CareRequest c JOIN dbo.[User] u ON u.UserID=c.PatientUserID WHERE u.Email=@patient;
        INSERT dbo.Payment(UserID,PharmacyOrderID,Amount,Status,PaidAt,CreatedAt)
        SELECT o.PatientUserID,o.PharmacyOrderID,15,'Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()
        FROM dbo.PharmacyOrder o JOIN dbo.[User] u ON u.UserID=o.PatientUserID WHERE u.Email=@patient;
        INSERT dbo.Commission(PaymentID,RateApplied,CommissionAmount,CreatedAt)
        SELECT p.PaymentID,20,CASE WHEN p.AppointmentID IS NOT NULL THEN 6 WHEN p.CareRequestID IS NOT NULL THEN 8 ELSE 3 END,SYSUTCDATETIME()
        FROM dbo.Payment p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@patient;
        INSERT dbo.CommissionRule(ServiceType,ProviderUserID,RatePercent,EffectiveFrom,IsActive)
        SELECT 'Appointment',UserID,20,DATEADD(day,-1,SYSUTCDATETIME()),1 FROM dbo.[User] WHERE Email=@doctor
        UNION ALL SELECT 'Care',UserID,20,DATEADD(day,-1,SYSUTCDATETIME()),1 FROM dbo.[User] WHERE Email=@nurse;
        COMMIT;""",**params)
        admin=Client(base); admin.ok('/api/auth/login','POST',dict(email=emails['admin'],password=password))
        doctor=Client(base); doctor.ok('/api/auth/login','POST',dict(email=emails['doctor'],password=password))
        dashboards={}
        for role,client in [('doctor',doctor),('nurse',Client(base)),('pharmacy',Client(base))]:
            if role!='doctor': client.ok('/api/auth/login','POST',dict(email=emails[role],password=password))
            dashboards[role]=client.ok('/api/user/bootstrap')
        for category in ['doctors','nurses','pharmacies','patients']:
            path='/api/admin/user-reports/'+category
            check(guest.call(path)[0]==401 and doctor.call(path)[0]==403,category+' authorization')
            data=admin.ok(path+'?search='+marker+'&page=1&size=1')
            check(data['total']==(2 if category=='doctors' else 1) and len(data['accounts'])==1,category+' search and pagination')
            if category=='doctors':
                pending=admin.ok(path+'?search='+marker+'&status=Pending%20Verification')
                check(pending['total']==1 and pending['accounts'][0]['email']==emails['draft'],'pending professional category')
            role={'doctors':'doctor','nurses':'nurse','pharmacies':'pharmacy','patients':'patient'}[category]
            account=admin.ok(path+'?search='+emails[role])['accounts'][0]
            report=admin.ok(path+'/'+str(account['id'])+'?period=today&lang=ar')
            check(report['account']['email']==emails[role] and len(report['tables'])>0,category+' report')
            old=admin.ok(path+'/'+str(account['id'])+'?period=custom&from=2000-01-01&to=2000-01-02&lang=en')
            check(all(not t['rows'] for t in old['tables'] if t['title'] in
                ['Appointment history','Care request history','Order history','Appointments','Nursing requests','Pharmacy orders','Store orders','Payments / invoice references']),
                category+' custom date filtering')
            if category in ('doctors','nurses'):
                expected='24.00 JOD' if category=='doctors' else '32.00 JOD'
                check(report['summary'].get('صافي الأرباح حسب اللوحة')==expected,category+' dashboard earnings')
                rows=dashboards[role]['appointments' if role=='doctor' else 'careRequests']
                row=next(r for r in rows if r['status']=='Completed')
                net=row['doctorNetEarnings'] if role=='doctor' else row['totalPrice']-row['careCommissionAmount']
                check(f'{net:.2f} JOD'==expected,category+' profile projection matches report')
            if category=='patients':
                check(report['summary'].get('صافي الإنفاق')=='85.00 JOD','patient successful payment spending')
            if category=='pharmacies':
                check(report['summary'].get('الأدوية الأكثر مبيعًا')==marker+' · 3' and
                      report['summary'].get('العمولة المسجلة')=='3.00 JOD','pharmacy sales and commission')
                row=next(r for r in dashboards['pharmacy']['orders'] if r.get('source')=='pharmacy-order' and r['status']=='Completed')
                check(report['summary'].get('صافي الأرباح حسب اللوحة')==f"{row['total']:.2f} JOD",
                      'pharmacy profile projection matches report')
            for suffix in ['?id='+str(account['id'])+'&preview=true&lang=ar','?search='+marker+'&lang=en']:
                req=urllib.request.Request(base+path+'/pdf'+suffix)
                with admin.opener.open(req,timeout=60) as response:
                    raw=response.read()
                    check(raw.startswith(b'%PDF-') and response.headers.get_content_type()=='application/pdf',category+' PDF '+('preview' if 'preview' in suffix else 'combined'))
        audit=sql("""SELECT COUNT(*) AS n FROM dbo.ActivityLog a JOIN dbo.[User] u ON a.ActorUserID=u.UserID
          WHERE u.Email=@admin AND a.Action IN ('User report viewed','User report PDF preview','Category report PDF downloaded')""",**params)[0]['n']
        check(audit>=12,'audit records persisted')
        if os.environ.get('REPORT_BROWSER')=='1':
            payload=dict(base=base,cookies=[dict(name=c.name,value=c.value,path=c.path) for c in admin.cookies],
                         accounts={c:emails[r] for c,r in [('doctors','doctor'),('nurses','nurse'),('pharmacies','pharmacy'),('patients','patient')]})
            result=subprocess.run(['node',str(root/'tests/admin-user-reports-browser.mjs')],input=json.dumps(payload),
                                  text=True,encoding='utf-8',cwd=root,timeout=120)
            check(result.returncode==0,'desktop and mobile browser checks')
        print('PASS',checks,'checks')
    finally:
        process.terminate()
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill(); process.wait()
        # Only rows belonging to this unique test run are removed.
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
        DECLARE @u TABLE(id int); INSERT @u SELECT UserID FROM dbo.[User] WHERE Email IN (@patient,@doctor,@nurse,@pharmacy,@admin,@draft);
        DELETE c FROM dbo.Commission c JOIN dbo.Payment p ON p.PaymentID=c.PaymentID WHERE p.UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.Payment WHERE UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.CommissionRule WHERE ProviderUserID IN (SELECT id FROM @u);
        DELETE FROM dbo.StoreOrder WHERE PatientUserId IN (SELECT id FROM @u);
        DELETE i FROM dbo.PharmacyOrderItem i JOIN dbo.PharmacyOrder o ON o.PharmacyOrderID=i.PharmacyOrderID WHERE o.PatientUserID IN (SELECT id FROM @u);
        DELETE FROM dbo.PharmacyOrder WHERE PatientUserID IN (SELECT id FROM @u);
        DELETE FROM dbo.CareRequest WHERE PatientUserID IN (SELECT id FROM @u);
        DELETE FROM dbo.Appointment WHERE PatientUserID IN (SELECT id FROM @u);
        DELETE FROM dbo.DoctorProfile WHERE UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.NurseProfile WHERE UserID IN (SELECT id FROM @u);
        DELETE b FROM dbo.InventoryBatch b JOIN dbo.PharmacyMedicine p ON p.PharmacyMedicineID=b.PharmacyMedicineID
          JOIN dbo.Medicine m ON m.MedicineID=p.MedicineID WHERE m.MedicineName=@marker;
        DELETE p FROM dbo.PharmacyMedicine p JOIN dbo.Medicine m ON m.MedicineID=p.MedicineID WHERE m.MedicineName=@marker;
        DELETE FROM dbo.Medicine WHERE MedicineName=@marker;
        DELETE FROM dbo.Pharmacy WHERE UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.CareService WHERE ServiceName=@marker;
        DELETE FROM dbo.Specialty WHERE SpecialtyName=@marker;
        DELETE FROM dbo.ProfessionalApplication WHERE UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.ActivityLog WHERE ActorUserID IN (SELECT id FROM @u);
        DELETE FROM dbo.Notification WHERE UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.CarePlusUserState WHERE UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN (SELECT id FROM @u);
        DELETE FROM dbo.[User] WHERE UserID IN (SELECT id FROM @u); COMMIT;""",**params)

if __name__=='__main__': main()
