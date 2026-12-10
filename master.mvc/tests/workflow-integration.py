"""Native HTTP + SQL integration. Only uniquely named disposable fixtures are removed."""
import json, secrets, subprocess, urllib.request, urllib.error, http.cookiejar, os, time
from pathlib import Path
from datetime import datetime, timedelta
ROOT=Path(__file__).resolve().parents[1]
CONNECTION=json.loads((ROOT/'appsettings.json').read_text())['ConnectionStrings']['CarePlusDatabase']
BASE=os.environ.get('CAREPLUS_TEST_URL','http://127.0.0.1:5089')
marker=os.environ.get('CAREPLUS_TEST_MARKER','native-'+secrets.token_hex(8))
password=secrets.token_urlsafe(24)
patient_email=marker+'@example.test'
fixture=None
checks=0
browser_fixture_file=os.environ.get('CAREPLUS_BROWSER_FIXTURE_FILE')
browser_fixture_timeout=int(os.environ.get('CAREPLUS_BROWSER_FIXTURE_TIMEOUT_SECONDS','900'))
def sql(query,**parameters):
    result=subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-File',str(ROOT/'tests/support/sql-query.ps1')],input=json.dumps(dict(connection=CONNECTION,query=query,parameters=parameters)),text=True,capture_output=True,timeout=30)
    if result.returncode: raise RuntimeError(result.stderr)
    return json.loads(result.stdout or '[]')
class Client:
    def __init__(self):self.client=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def call(self,path,body=None,method=None,raw=None,content_type='application/json'):
        headers={'Content-Type':content_type}
        if body is not None or raw is not None or method in ['PATCH','POST','PUT','DELETE']:
            _,token=self.call('/api/auth/antiforgery');headers['X-CSRF-TOKEN']=token['token']
        request=urllib.request.Request(BASE+path,data=raw if raw is not None else json.dumps(body).encode() if body is not None else None,headers=headers,method=method)
        try:r=self.client.open(request,timeout=30)
        except urllib.error.HTTPError as e:r=e
        data=r.read()
        try:data=json.loads(data)
        except ValueError:pass
        return r.status,data
    def ok(self,path,body=None,method=None,**kw):
        global checks
        status,result=self.call(path,body,method,**kw)
        assert status==200 and not (isinstance(result,dict) and result.get('ok') is False),(path,status,result)
        checks+=1;return result
    def login(self,email):return self.ok('/api/auth/login',{'email':email,'password':password})
def reject(client,path,body,method='PATCH',statuses=(400,403,404)):
    global checks
    status,result=client.call(path,body,method);assert status in statuses,(path,status,result);checks+=1
def wait_for_browser_verification():
    """Keep only random, disposable accounts available for a bounded browser test.

    The generated credential file is intentionally temporary, excluded from logs, and
    removed by the finally block even if the browser test or this suite fails.
    Create `<fixture>.complete` after browser verification to continue with the API suite.
    """
    if not browser_fixture_file:
        return
    path=Path(browser_fixture_file)
    completion=Path(str(path)+'.complete')
    payload={
        'baseUrl':BASE,
        'marker':marker,
        'password':password,
        'accounts':{
            'patient':patient_email,
            'doctor':marker+'-doctor@example.test',
            'nurse':marker+'-nurse@example.test',
            'pharmacy':marker+'-pharmacy@example.test',
            'admin':marker+'-admin@example.test',
            'other':marker+'-other@example.test',
        },
    }
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(payload),encoding='utf-8')
    print('Browser fixture is ready; credentials are stored only in the configured temporary file.',flush=True)
    deadline=time.monotonic()+browser_fixture_timeout
    while not completion.exists():
        if time.monotonic()>=deadline:
            raise TimeoutError('Browser fixture verification timed out; cleanup will now run.')
        time.sleep(.25)
    completion.unlink()
    print('Browser fixture completion signal received.',flush=True)
try:
    patient=Client();patient.ok('/api/auth/register',dict(name='Native Integration',email=patient_email,phone='0790000000',password=password,role='patient'));patient.login(patient_email)
    setup=sql('''SET XACT_ABORT ON;BEGIN TRANSACTION;
      DECLARE @patient INT=(SELECT UserID FROM dbo.[User] WHERE Email=@email);
      DECLARE @doctor INT,@nurse INT,@pharmacy INT,@admin INT,@other INT;
      INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive) SELECT (SELECT RoleID FROM dbo.[Role] WHERE RoleName='Doctor'),@marker+' Doctor',@marker+'-doctor@example.test',PasswordHash,'0790000000',1 FROM dbo.[User] WHERE UserID=@patient;SET @doctor=SCOPE_IDENTITY();
      INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive) SELECT (SELECT RoleID FROM dbo.[Role] WHERE RoleName='Nurse'),@marker+' Nurse',@marker+'-nurse@example.test',PasswordHash,'0790000000',1 FROM dbo.[User] WHERE UserID=@patient;SET @nurse=SCOPE_IDENTITY();
      INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive) SELECT (SELECT RoleID FROM dbo.[Role] WHERE RoleName='Pharmacy'),@marker+' Pharmacy',@marker+'-pharmacy@example.test',PasswordHash,'0790000000',1 FROM dbo.[User] WHERE UserID=@patient;SET @pharmacy=SCOPE_IDENTITY();
      INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive) SELECT (SELECT RoleID FROM dbo.[Role] WHERE RoleName='Admin'),@marker+' Admin',@marker+'-admin@example.test',PasswordHash,'0790000000',1 FROM dbo.[User] WHERE UserID=@patient;SET @admin=SCOPE_IDENTITY();
      INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive) SELECT RoleID,@marker+' Other',@marker+'-other@example.test',PasswordHash,'0790000000',1 FROM dbo.[User] WHERE UserID=@patient;SET @other=SCOPE_IDENTITY();
      INSERT dbo.DoctorProfile(UserID,SpecialtyID,ClinicName,ClinicAddress,ConsultationFee,IsAvailable) SELECT @doctor,MIN(SpecialtyID),'Test clinic','Test clinic address',30,1 FROM dbo.Specialty;
      DECLARE @d INT=SCOPE_IDENTITY();
      INSERT dbo.NurseProfile(UserID,ServiceArea,HourlyRate,IsAvailable) VALUES(@nurse,'Amman',12,1);DECLARE @n INT=SCOPE_IDENTITY();
      INSERT dbo.Pharmacy(UserID,PharmacyName,AddressText,IsOpen,IsActive) VALUES(@pharmacy,@marker,'Test pharmacy address',1,1);DECLARE @p INT=SCOPE_IDENTITY();
      INSERT dbo.DoctorSchedule(DoctorID,DayOfWeek,StartTime,EndTime) SELECT @d,v.day,'09:00','17:00' FROM (VALUES(1),(2),(3),(4),(5),(6),(7))v(day);
      INSERT dbo.NurseSchedule(NurseID,DayOfWeek,StartTime,EndTime) SELECT @n,v.day,'09:00','17:00' FROM (VALUES(1),(2),(3),(4),(5),(6),(7))v(day);
      COMMIT;SELECT @patient patient,@doctor doctorUser,@nurse nurseUser,@pharmacy pharmacyUser,@admin adminUser,@other otherUser,@d doctor,@n nurse,@p pharmacy,(SELECT MIN(CategoryID) FROM dbo.Category) category,(SELECT TOP 1 SpecialtyName FROM dbo.Specialty ORDER BY SpecialtyID) specialty;''',email=patient_email,marker=marker)
    fixture=setup[0]
    if os.environ.get('CAREPLUS_NOTIFICATION_EVENTS_ONLY'):
        sql("INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,LicenseNumber,LicenseExpiresAt,CreatedAt) SELECT UserID,RoleID,'Approved','DISPOSABLE-TEST',DATEADD(year,1,CAST(SYSUTCDATETIME() AS DATE)),SYSUTCDATETIME() FROM dbo.[User] WHERE Email LIKE @pattern AND RoleID IN(SELECT RoleID FROM dbo.[Role] WHERE RoleName IN('Doctor','Nurse','Pharmacy'));",pattern=marker+'%')
    doctor,nurse,pharmacy,admin,other=[Client() for _ in range(5)]
    for client,suffix in [(doctor,'doctor'),(nurse,'nurse'),(pharmacy,'pharmacy'),(admin,'admin'),(other,'other')]:client.login(marker+'-'+suffix+'@example.test')
    wait_for_browser_verification()
    if os.environ.get('CAREPLUS_BROWSER_ONLY'):
        raise SystemExit(0)
    assert patient.ok('/health/database')['connected'] is True
    patient.ok('/api/ai/chat',dict(message='غير رقم تلفوني 0791111111'))
    phone_result=patient.ok('/api/ai/chat',dict(message='أكد'));assert not phone_result['refused'],phone_result
    assert sql('SELECT Phone FROM dbo.[User] WHERE UserID=@id',id=fixture['patient'])[0]['Phone']=='0791111111'
    date=(datetime.now()+timedelta(days=35)).strftime('%Y-%m-%d')
    booking=dict(doctorId=str(fixture['doctor']),date=date,time='10:00',consultationFee=.01,depositAmount=.01)
    # Drive the real chat endpoint using disposable patient/provider fixtures.
    chat=lambda message: patient.ok('/api/ai/chat',dict(message=message))
    for message in ['الصيدليات','ملفي الشخصي','طلبات الرعاية','خدمات الرعاية']:
        read=chat(message);assert not read['refused'] and read['action']['type']=='Records',read
    # The customer page and assistant must both use the server-side pharmacy search.
    panadol=patient.ok('/api/pharmacy/search?area=Zarqa&medicines=Panadol')
    assert len(panadol['pharmacies'])==3,panadol
    assert all(any('paracetamol' in medicine['name'].lower() and medicine['quantity']>0 for medicine in pharmacy['medicines']) for pharmacy in panadol['pharmacies']),panadol
    pharmacy_chat=chat('وين بلاقي بانادول بالزرقاء؟')
    assert pharmacy_chat['action']['type']=='PharmacySearch' and len(pharmacy_chat['action']['result']['pharmacies'])==3,pharmacy_chat
    search=chat('بدي احجز عند دكتور')
    assert search['action']['type']=='SearchDoctors',search
    assert any(d['doctorID']==fixture['doctor'] for d in search['action']['doctors']),search
    # Selecting a doctor must immediately return real seven-day availability,
    # support date pagination, and revalidate the clicked slot before confirmation.
    automatic=chat('doctor '+str(fixture['doctor']))
    assert automatic['action']['type']=='AppointmentAvailability',automatic
    automatic_dates=automatic['action']['dates'];assert automatic_dates,automatic
    assert automatic['action']['doctorName']==next(d['doctorName'] for d in search['action']['doctors'] if d['doctorID']==fixture['doctor'])
    more=chat('show more dates');assert more['action']['type']=='AppointmentAvailability',more
    first_date=automatic_dates[0]['date'];first_time=automatic_dates[0]['slots'][0]
    automatic_summary=chat('slot '+first_date+' '+first_time);assert automatic_summary['action']['type']=='ConfirmationRequired',automatic_summary
    automatic_booking=chat('أكد');assert not automatic_booking['refused'],automatic_booking
    automatic_id=automatic_booking['action']['appointmentId']
    assert sql('SELECT Status FROM dbo.Appointment WHERE AppointmentID=@id AND PatientUserID=@patient',id=automatic_id,patient=fixture['patient'])[0]['Status']=='Pending'
    assert any(a['id']==str(automatic_id) for a in patient.ok('/api/user/bootstrap')['appointments'])
    chat('بدي احجز عند دكتور')
    chat('doctor '+str(fixture['doctor']))
    slots=chat(date);assert '09:00' in slots['action']['slots'],slots
    summary=chat('09:00');assert summary['action']['type']=='ConfirmationRequired',summary
    assert len(sql('SELECT AppointmentID FROM dbo.Appointment WHERE PatientUserID=@id',id=fixture['patient']))==1
    confirmed=chat('أكد');assert not confirmed['refused'],confirmed
    chat_id=confirmed['action']['appointmentId']
    assert sql('SELECT Status FROM dbo.Appointment WHERE AppointmentID=@id AND PatientUserID=@patient',id=chat_id,patient=fixture['patient'])[0]['Status']=='Pending'
    assert any(a['id']==str(chat_id) for a in patient.ok('/api/user/bootstrap')['appointments'])
    chat('غير الموعد '+str(chat_id)+' '+date+' 09:30')
    moved_chat=chat('أكد');assert not moved_chat['refused'],moved_chat
    assert sql('SELECT CONVERT(VARCHAR(5),StartsAt,108) time FROM dbo.Appointment WHERE AppointmentID=@id',id=chat_id)[0]['time']=='09:30'
    repeat=chat('أكد');assert 'appointmentId' not in str(repeat.get('action'))
    for action,params in [('RescheduleAppointment',dict(appointmentId=chat_id,date=date,time='09:30')),('CancelAppointment',dict(appointmentId=chat_id))]:
        pending=patient.ok('/api/ai/action',dict(action=action,parameters=params))
        assert pending['requiresConfirmation']
        payload=dict(action=action,parameters=params,confirmationToken=pending['confirmationToken'])
        assert patient.ok('/api/ai/action',payload)['success']
        assert not patient.ok('/api/ai/action',payload)['success']
    print('PASS: authenticated chat booking, SQL persistence, bootstrap visibility, action reschedule/cancel and duplicate token rejection',flush=True)
    assert '10:00' in patient.ok('/api/appointments/availability?doctorId='+str(fixture['doctor'])+'&date='+date)['slots']
    appointment=patient.ok('/api/appointments',booking)['record'];assert float(appointment['consultationFee'])==30
    assert '10:00' not in patient.ok('/api/appointments/availability?doctorId='+str(fixture['doctor'])+'&date='+date)['slots']
    reject(patient,'/api/appointments',booking,'POST')
    reject(other,'/api/appointments/'+appointment['id'],dict(status='Cancelled'))
    doctor.ok('/api/appointments/'+appointment['id'],dict(status='Accepted'),'PATCH')
    reject(patient,'/api/appointments/'+appointment['id'],dict(status='Completed',paymentStatus='Paid',paymentVerified=True))
    reject(doctor,'/api/appointments/'+appointment['id'],dict(status='Completed',paymentStatus='Paid',paymentVerified=True))
    chat('الغي الموعد '+appointment['id']); cancelled_chat=chat('أكد');assert not cancelled_chat['refused'],cancelled_chat
    assert sql('SELECT Status FROM dbo.Appointment WHERE AppointmentID=@id',id=int(appointment['id']))[0]['Status']=='Cancelled'
    notice=sql('SELECT TOP 1 NotificationID id FROM dbo.Notification WHERE UserID=@id',id=fixture['patient'])[0]['id']
    chat('read notification '+str(notice));notice_read=chat('أكد');assert not notice_read['refused'],notice_read
    assert sql('SELECT IsRead isRead FROM dbo.Notification WHERE NotificationID=@id',id=notice)[0]['isRead']
    temporary_notice=sql("INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt) OUTPUT INSERTED.NotificationID id VALUES(@user,N'Native test notification',N'Temporary integration notification',0,SYSUTCDATETIME())",user=fixture['patient'])[0]['id']
    patient.ok('/api/user/notifications/read-all',{},'PATCH')
    assert sql('SELECT IsRead isRead FROM dbo.Notification WHERE NotificationID=@id AND UserID=@user',id=temporary_notice,user=fixture['patient'])[0]['isRead']
    patient.ok('/api/user/notifications/'+str(temporary_notice),None,'DELETE')
    assert not sql('SELECT NotificationID FROM dbo.Notification WHERE NotificationID=@id AND UserID=@user',id=temporary_notice,user=fixture['patient'])
    chat('بدي ممرض بالبيت');chat('nurse '+str(fixture['nurse']));chat(date+' 09:00 1');chat('name: Temporary care recipient');chat('address: Temporary care visit address')
    care_chat=chat('أكد');assert not care_chat['refused'],care_chat
    care_chat_id=care_chat['action']['careRequestId']
    assert sql('SELECT QuotedTotal total FROM dbo.CareRequest WHERE CareRequestID=@id AND PatientUserID=@patient',id=care_chat_id,patient=fixture['patient'])[0]['total']==12
    chat('cancel care request '+str(care_chat_id));assert not chat('أكد')['refused']
    visit=dict(assignedNurseId=str(fixture['nurse']),date=date,time='11:00',duration=2,address='Test visit address',elderlyName='Test recipient',service='Home care',totalPrice=.01)
    care=patient.ok('/api/care-requests',visit)['record'];assert float(care['totalPrice'])==24
    if os.environ.get('CAREPLUS_NOTIFICATION_EVENTS_ONLY'):
        from urllib.parse import urlencode
        available=patient.ok('/api/care-requests/available-nurses?'+urlencode(dict(date=date,time='11:00',duration=2,service='Home care')))
        assert str(fixture['nurse']) not in [n['nurseId'] for n in available['nurses']]
        available=patient.ok('/api/care-requests/available-nurses?'+urlencode(dict(date=date,time='15:00',duration=2,service='Home care')))
        assert str(fixture['nurse']) in [n['nurseId'] for n in available['nurses']]
        available=patient.ok('/api/care-requests/available-nurses?'+urlencode(dict(date=date,time='16:00',duration=2,service='Home care')))
        assert str(fixture['nurse']) not in [n['nurseId'] for n in available['nurses']]
        print('PASS SQL nurse availability: conflict excluded, full shift available, shift overrun excluded',flush=True)
    reject(patient,'/api/care-requests',visit,'POST')
    reject(other,'/api/care-requests/'+care['id'],dict(status='Cancelled'))
    nurse.ok('/api/care-requests/'+care['id'],dict(status='Accepted'),'PATCH')
    patient.ok('/api/care-requests/'+care['id'],dict(status='Cancelled'),'PATCH')
    expiry=(datetime.now()+timedelta(days=365)).strftime('%Y-%m-%d')
    listing=pharmacy.ok(f"/api/pharmacy/{fixture['pharmacy']}/inventory",dict(name=marker+' medicine',price=7.5,quantity=5,expiry=expiry))['id']
    blocked_medicine=patient.ok('/api/ai/chat',dict(message='order medicine '+str(listing)+' 1'))
    assert blocked_medicine['refused'] and 'prescription' in blocked_medicine['message'].lower(),blocked_medicine
    assert sql('SELECT SUM(QuantityAvailable) stock FROM dbo.InventoryBatch WHERE PharmacyMedicineID=@id',id=listing)[0]['stock']==5
    order=patient.ok('/api/pharmacy/orders',dict(pharmacyId=fixture['pharmacy'],deliveryAddress='Test delivery address',items=[dict(id=listing,quantity=2)],total=.01))['record'];assert float(order['total'])==17
    reject(other,'/api/pharmacy/orders/'+order['numericId'],dict(status='Cancelled'))
    pharmacy.ok('/api/pharmacy/orders/'+order['numericId'],dict(status='Accepted'),'PATCH')
    pharmacy.ok('/api/pharmacy/orders/'+order['numericId'],dict(status='Cancelled'),'PATCH')
    assert sql('SELECT SUM(QuantityAvailable) stock FROM dbo.InventoryBatch WHERE PharmacyMedicineID=@id',id=listing)[0]['stock']==5
    reject(pharmacy,'/api/pharmacy/orders/'+order['numericId'],dict(status='Cancelled'))
    product=admin.ok('/api/store/products',dict(name=marker+' product',categoryId=fixture['category'],price=4.5,quantity=5))['record']
    cp=dict(action='AddToCart',parameters=dict(productId=int(product['id']),quantity=1))
    pending_cart=patient.ok('/api/ai/action',cp);cp['confirmationToken']=pending_cart['confirmationToken'];assert patient.ok('/api/ai/action',cp)['success']
    cart_state=sql("SELECT StateValue value FROM dbo.CarePlusUserState WHERE UserID=@id AND StateKey='careplusCart'",id=fixture['patient'])[0]['value']
    assert json.loads(cart_state)[0]['product']['id']==product['id']
    patient.ok('/api/user/state',dict(key='careplusCart',value=json.dumps([dict(product=product,quantity=2)])))
    assert patient.ok('/api/ai/action',dict(action='GetCart',parameters={}))['data']['total']==9
    patient.ok('/api/user/state',dict(key='careplusCart',value=json.dumps([dict(product=product,quantity=1)])))
    chat('checkout'); checkout_summary=chat('address: Temporary integration delivery address')
    assert checkout_summary['action']['type']=='ConfirmationRequired'
    checked_out=chat('أكد');assert not checked_out['refused'],checked_out
    chat_order=checked_out['action'];assert chat_order['total']==7 and chat_order['status']=='Pending',chat_order
    assert sql('SELECT PatientUserID FROM dbo.StoreOrder WHERE StoreOrderID=@id',id=chat_order['numericId'])[0]['PatientUserID']==fixture['patient']
    patient.ok('/api/store/orders/'+str(chat_order['numericId'])+'/cancel',{},'POST')
    store_order=patient.ok('/api/store/orders',dict(items=[dict(productId=int(product['id']),quantity=2)],deliveryAddress='Test store address'))['record'];assert float(store_order['total'])==11.5
    patient.ok('/api/store/orders/'+str(store_order['numericId'])+'/cancel',{},'POST')
    if os.environ.get('CAREPLUS_NOTIFICATION_EVENTS_ONLY'):
        for recipient,title in [(fixture['doctorUser'],'New appointment request'),(fixture['nurseUser'],'New care request'),(fixture['pharmacyUser'],'New pharmacy order'),(fixture['patient'],'Appointment updated'),(fixture['patient'],'Care request updated'),(fixture['patient'],'Pharmacy order updated'),(fixture['patient'],'Store order created'),(fixture['patient'],'Store order cancelled')]:
            assert sql('SELECT COUNT(*) n FROM dbo.Notification WHERE UserID=@recipient AND Title=@title',recipient=recipient,title=title)[0]['n']>0,(recipient,title)
            print('PASS actual workflow SQL notification: '+title,flush=True)
        before=sql('SELECT COUNT(*) n FROM dbo.Notification WHERE UserID=@id',id=fixture['patient'])[0]['n']
        reject(patient,'/api/store/orders/'+str(store_order['numericId'])+'/cancel',{},'POST')
        reject(pharmacy,'/api/pharmacy/orders/'+order['numericId'],dict(status='Cancelled'))
        assert sql('SELECT COUNT(*) n FROM dbo.Notification WHERE UserID=@id',id=fixture['patient'])[0]['n']==before
        print('PASS repeated terminal cancellations do not duplicate notifications; payment settlement remains unavailable without an authorized payment backend',flush=True)
        raise SystemExit(0)
    admin.ok('/api/admin/dashboard');report=admin.ok('/api/admin/revenue');assert all(t['paymentVerified'] for t in report['transactions'])
    created=admin.ok('/api/admin/users',dict(name=marker+' Created nurse',email=marker+'-created-nurse@example.test',phone='0790000000',password=password,role='Nurse'))['record']
    temp_nurse=Client();temp_nurse.login(marker+'-created-nurse@example.test')
    assert temp_nurse.ok('/api/auth/me')['account']['mustChangePassword'] is True
    reject(temp_nurse,'/api/nurses/me/profile',dict(name='Blocked update',hourlyRate=10),'PUT',statuses=(403,))
    new_password=secrets.token_urlsafe(24)
    temp_nurse.ok('/api/auth/change-password',dict(currentPassword=password,password=new_password))
    temp_nurse.ok('/api/auth/login',dict(email=marker+'-created-nurse@example.test',password=new_password))
    assert temp_nurse.ok('/api/auth/me')['account']['mustChangePassword'] is False
    temp_nurse.ok('/api/nurses/me/profile',dict(name=marker+' Created nurse',phone='0790000000',area='Amman',hourlyRate=16),'PUT')
    admin.ok('/api/admin/commission-rules',dict(serviceType='Doctor',providerUserId=fixture['doctorUser'],rate=13))
    reject(other,'/api/admin/commission-rules',dict(serviceType='Doctor',rate=99),'POST',statuses=(403,))
    doctor.ok('/api/doctors/me/profile',dict(name=marker+' Doctor',phone='0790000000',workplace='Native clinic',address='Native clinic address',fee=35,specialty=fixture['specialty']),'PUT')
    doctor.ok('/api/doctors/me/schedule',[dict(day=d,start='09:00',end='17:00') for d in range(7)],'PUT')
    blocked_date=(datetime.now()+timedelta(days=36)).strftime('%Y-%m-%d')
    doctor.ok('/api/doctors/me/schedule',dict(days=[dict(day=d,start='09:00',end='17:00') for d in range(7)],holidays=[dict(date=blocked_date,note='Native test leave')]),'PUT')
    assert not patient.ok('/api/appointments/availability?doctorId='+str(fixture['doctor'])+'&date='+blocked_date)['slots']
    reject(doctor,'/Doctor/missing-page.html',None,'GET',statuses=(404,))
    nurse.ok('/api/nurses/me/profile',dict(name=marker+' Nurse',phone='0790000000',area='Amman',hourlyRate=15),'PUT')
    nurse.ok('/api/nurses/me/schedule',[dict(day=d,start='09:00',end='17:00') for d in range(7)],'PUT')
    boundary='careplus-'+secrets.token_hex(8)
    multipart=(f'--{boundary}\r\nContent-Disposition: form-data; name="role"\r\n\r\ndoctor\r\n--{boundary}\r\nContent-Disposition: form-data; name="documentType"\r\n\r\nlicenseDocument\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\nNative test\r\n--{boundary}--\r\n').encode()
    uploaded=other.ok('/api/professional-verification/documents',method='POST',raw=multipart,content_type='multipart/form-data; boundary='+boundary)
    application=other.ok('/api/professional-verification/doctor',dict(licenseNumber=marker,licenseExpiry=expiry,graduationYear=2020,university='Test university',specialization=fixture['specialty'],draft=False))
    reject(patient,'/api/professional-verification/'+str(application['applicationId'])+'/review',dict(decision='approve'),'POST',statuses=(403,))
    admin.ok('/api/professional-verification/'+str(application['applicationId'])+'/review',dict(decision='approve'),'POST')
    for client,path in [(doctor,'/Doctor/index.html'),(nurse,'/Nurse/index.html'),(pharmacy,'/Pharmacy/dashboard.html'),(admin,'/Admin/index.html'),(patient,'/Book/index.html')]:client.ok(path)
    print(f'PASS: {checks} live native workflow/security/routing checks; server prices and pharmacy stock restoration verified',flush=True)
finally:
    # Scope every cleanup operation to the random marker or fixture-created user IDs.
    documents=sql('SELECT d.FileUrl FROM dbo.Document d JOIN dbo.ProfessionalApplication a ON a.ApplicationID=d.ApplicationID JOIN dbo.[User] u ON u.UserID=a.UserID WHERE u.Email LIKE @pattern',pattern=marker+'%')
    sql('''SET XACT_ABORT ON;BEGIN TRANSACTION;
      DECLARE @users TABLE(id INT PRIMARY KEY);INSERT @users SELECT UserID FROM dbo.[User] WHERE Email LIKE @pattern;
      DELETE c FROM dbo.Commission c JOIN dbo.Payment p ON p.PaymentID=c.PaymentID WHERE p.UserID IN(SELECT id FROM @users);
      DELETE FROM dbo.Payment WHERE UserID IN(SELECT id FROM @users);
      DELETE i FROM dbo.PharmacyOrderItem i JOIN dbo.PharmacyOrder o ON o.PharmacyOrderID=i.PharmacyOrderID WHERE o.PatientUserID IN(SELECT id FROM @users);
      DELETE FROM dbo.PharmacyOrder WHERE PatientUserID IN(SELECT id FROM @users);
      DELETE b FROM dbo.InventoryBatch b JOIN dbo.PharmacyMedicine m ON m.PharmacyMedicineID=b.PharmacyMedicineID JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID WHERE p.UserID IN(SELECT id FROM @users);
      DELETE m FROM dbo.PharmacyMedicine m JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID WHERE p.UserID IN(SELECT id FROM @users);
      DELETE FROM dbo.Pharmacy WHERE UserID IN(SELECT id FROM @users);DELETE FROM dbo.Medicine WHERE MedicineName=@medicine;
      DELETE i FROM dbo.StoreOrderItem i JOIN dbo.StoreOrder o ON o.StoreOrderID=i.StoreOrderID WHERE o.PatientUserID IN(SELECT id FROM @users);
      DELETE FROM dbo.StoreOrder WHERE PatientUserID IN(SELECT id FROM @users);
      DELETE ci FROM dbo.CartItem ci JOIN dbo.Cart c ON c.CartID=ci.CartID WHERE c.UserID IN(SELECT id FROM @users);DELETE FROM dbo.Cart WHERE UserID IN(SELECT id FROM @users);
      DELETE FROM dbo.Product WHERE ProductName=@product;
      DELETE v FROM dbo.CareVisit v JOIN dbo.CareAssignment a ON a.AssignmentID=v.AssignmentID JOIN dbo.CareRequest r ON r.CareRequestID=a.CareRequestID WHERE r.PatientUserID IN(SELECT id FROM @users);
      DELETE a FROM dbo.CareAssignment a JOIN dbo.CareRequest r ON r.CareRequestID=a.CareRequestID WHERE r.PatientUserID IN(SELECT id FROM @users);
      DELETE FROM dbo.CareRequest WHERE PatientUserID IN(SELECT id FROM @users);DELETE FROM dbo.Appointment WHERE PatientUserID IN(SELECT id FROM @users);
      DELETE s FROM dbo.DoctorSchedule s JOIN dbo.DoctorProfile d ON d.DoctorID=s.DoctorID WHERE d.UserID IN(SELECT id FROM @users);
      DELETE t FROM dbo.DoctorTimeOff t JOIN dbo.DoctorProfile d ON d.DoctorID=t.DoctorID WHERE d.UserID IN(SELECT id FROM @users);DELETE FROM dbo.DoctorProfile WHERE UserID IN(SELECT id FROM @users);
      DELETE s FROM dbo.NurseSchedule s JOIN dbo.NurseProfile n ON n.NurseID=s.NurseID WHERE n.UserID IN(SELECT id FROM @users);DELETE FROM dbo.NurseProfile WHERE UserID IN(SELECT id FROM @users);
      DELETE d FROM dbo.Document d JOIN dbo.ProfessionalApplication a ON a.ApplicationID=d.ApplicationID WHERE a.UserID IN(SELECT id FROM @users);DELETE FROM dbo.ProfessionalApplication WHERE UserID IN(SELECT id FROM @users);
      DELETE FROM dbo.CommissionRule WHERE ProviderUserID IN(SELECT id FROM @users);DELETE FROM dbo.ActivityLog WHERE ActorUserID IN(SELECT id FROM @users);
      DELETE m FROM dbo.AIMessage m JOIN dbo.AIConversation c ON c.ConversationID=m.ConversationID WHERE c.UserID IN(SELECT id FROM @users);DELETE FROM dbo.AIConversation WHERE UserID IN(SELECT id FROM @users);
      DELETE FROM dbo.Notification WHERE UserID IN(SELECT id FROM @users);DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN(SELECT id FROM @users);DELETE FROM dbo.CarePlusUserState WHERE UserID IN(SELECT id FROM @users);DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN(SELECT id FROM @users);DELETE FROM dbo.[User] WHERE UserID IN(SELECT id FROM @users);COMMIT;''',pattern=marker+'%',medicine=marker+' medicine',product=marker+' product')
    for document in documents:
        name=document['FileUrl']
        if len(name)==32 and all(c in '0123456789abcdef' for c in name):
            path=ROOT/'App_Data/Documents'/name
            if path.is_file():path.unlink()
    if browser_fixture_file:
        for path in (Path(browser_fixture_file),Path(browser_fixture_file+'.complete')):
            if path.is_file():path.unlink()
    print('Temporary fixture cleanup completed.',flush=True)
