"""Targeted SQL-backed regressions. Creates only disposable test-database fixtures.

Build the MVC app and HealthcareAgentChecks first. Set AI_TEST_DLL and
AI_PROBE_DLL to select a build. Use --baseline to record observations only.
"""
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import uuid
from datetime import datetime, timedelta, timezone

fixture = runpy.run_path(str(Path(__file__).with_name('ai-role-integration.py')))
sql, root = fixture['sql'], fixture['ROOT']
baseline = '--baseline' in sys.argv
failures = []


def run(base, marker, password, clients, own, other):
    # The shared fixture verifies the database name and cleans up its own rows.
    today = (datetime.now(timezone.utc) + timedelta(hours=3)).date()
    next_week = today - timedelta(days=(today.weekday() + 1) % 7) + timedelta(days=7)
    at_next = str(next_week + timedelta(days=1)) + 'T10:00:00'
    at_after = str(next_week + timedelta(days=8)) + 'T10:00:00'
    sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
      INSERT dbo.Medicine(MedicineName,Strength,IsActive) VALUES (N'Panadol ' + @m,'500 mg',1),(N'Test low ' + @m,'1 mg',1),(N'Test high ' + @m,'2 mg',1),(N'Test empty ' + @m,'1 mg',1);
      INSERT dbo.PharmacyMedicine(PharmacyID,MedicineID,UnitPrice,IsListed)
      SELECT p.PharmacyID,m.MedicineID,CASE WHEN m.MedicineName LIKE 'Panadol%' THEN 8 ELSE 3 END,1
      FROM dbo.Pharmacy p CROSS JOIN dbo.Medicine m JOIN dbo.[User] u ON u.UserID=p.UserID
      WHERE u.Email IN (@ph,@ph2) AND m.MedicineName LIKE '%' + @m;
      INSERT dbo.InventoryBatch(PharmacyMedicineID,BatchNumber,ExpiresAt,QuantityAvailable)
      SELECT pm.PharmacyMedicineID,LEFT(CONVERT(varchar(36),NEWID()),16),DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),
        CASE WHEN m.MedicineName LIKE 'Panadol%' THEN 48 WHEN m.MedicineName LIKE 'Test low%' THEN 3 WHEN m.MedicineName LIKE 'Test empty%' THEN 0 ELSE 84 END
      FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID WHERE m.MedicineName LIKE '%' + @m;
      UPDATE p SET AddressText=CASE WHEN u.Email=@ph THEN N'Irbid' ELSE N'Amman' END,
        Latitude=CASE WHEN u.Email=@ph THEN 32.55 ELSE 31.95 END,Longitude=35.85
        FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email IN (@ph,@ph2);
      INSERT dbo.ContactMessage(SubmissionId,UserId,SenderName,SenderEmail,Subject,Body,Type,CreatedAt,IsRead,ConsentToPublish)
      SELECT NEWID(),UserID,FullName,Email,@m + ' inquiry','Booking question','Inquiry',SYSUTCDATETIME(),0,0 FROM dbo.[User] WHERE Email=@patient;
      DECLARE @patientId int=(SELECT UserID FROM dbo.[User] WHERE Email=@patient);
      DECLARE @phId int=(SELECT p.PharmacyID FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@ph);
      DECLARE @pm int=(SELECT pm.PharmacyMedicineID FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID WHERE pm.PharmacyID=@phId AND m.MedicineName LIKE 'Panadol%' + @m);
      DECLARE @low int=(SELECT pm.PharmacyMedicineID FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID WHERE pm.PharmacyID=@phId AND m.MedicineName LIKE 'Test low%' + @m);
      INSERT dbo.PharmacyOrder(PatientUserID,PharmacyID,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
      VALUES(@patientId,@phId,@m,38,'Completed','Delivered',SYSUTCDATETIME(),SYSUTCDATETIME());
      DECLARE @order int=CONVERT(int,SCOPE_IDENTITY());
      INSERT dbo.PharmacyOrderItem(PharmacyOrderID,PharmacyMedicineID,Quantity,UnitPriceAtOrder)
      VALUES(@order,@pm,4,8),(@order,@low,2,3);
      UPDATE dbo.Appointment SET Status='Completed' WHERE PatientUserID=@patientId;
      INSERT dbo.Appointment(PatientUserID,DoctorID,StartsAt,EndsAt,ConsultationFee,DepositAmount,Status,CreatedAt)
      SELECT @patientId,d.DoctorID,CONVERT(datetime2,v.at,126),DATEADD(minute,30,CONVERT(datetime2,v.at,126)),
        30,6,'Accepted',SYSUTCDATETIME() FROM dbo.DoctorProfile d JOIN dbo.[User] u ON u.UserID=d.UserID
      CROSS JOIN (VALUES (@next),( @after)) v(at) WHERE u.Email=@doctor;
      UPDATE dbo.Product SET StockQuantity=3 WHERE ProductName=@m + ' product';
      INSERT dbo.Product(CategoryID,ProductName,UnitPrice,StockQuantity,IsActive)
      SELECT MIN(CategoryID),@m + ' high product',5,100,1 FROM dbo.Category;
      INSERT dbo.Product(CategoryID,ProductName,UnitPrice,StockQuantity,IsActive)
      SELECT MIN(CategoryID),'Blood Pressure Monitor ' + @m + ' A',12,30,1 FROM dbo.Category
      UNION ALL SELECT MIN(CategoryID),'Blood Pressure Monitor ' + @m + ' B',20,30,1 FROM dbo.Category;
      INSERT dbo.Cart(UserId,UpdatedAt) VALUES(@patientId,SYSUTCDATETIME());
      DECLARE @cart int=CONVERT(int,SCOPE_IDENTITY()), @product int=(SELECT ProductID FROM dbo.Product WHERE ProductName=@m + ' product');
      INSERT dbo.CartItem(CartId,ProductId,Quantity) VALUES(@cart,@product,3);
      DECLARE @cartItem int=CONVERT(int,SCOPE_IDENTITY());
      INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
      VALUES(@patientId,@m,15,'Completed','Delivered',SYSUTCDATETIME(),SYSUTCDATETIME());
      DECLARE @storeOrder int=CONVERT(int,SCOPE_IDENTITY());
      INSERT dbo.StoreOrderItem(StoreOrderId,CartItemId,ProductId,Quantity,UnitPriceAtOrder) VALUES(@storeOrder,@cartItem,@product,3,5);
      INSERT dbo.Payment(UserID,StoreOrderID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
      VALUES(@patientId,@storeOrder,15,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME());
      UPDATE dbo.CareRequest SET Status='Completed',CareServiceID=COALESCE(
        (SELECT MIN(CareServiceID) FROM dbo.CareService WHERE ServiceName='Companion Care Visit'),CareServiceID)
      WHERE PatientUserID=@patientId;
      INSERT dbo.Payment(UserID,CareRequestID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
      SELECT @patientId,CareRequestID,6,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()
      FROM dbo.CareRequest WHERE PatientUserID=@patientId;
      INSERT dbo.Payment(UserID,PharmacyOrderID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
      VALUES(@patientId,@order,10,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME());
      INSERT dbo.Commission(PaymentID,RateApplied,CommissionAmount,CreatedAt)
      SELECT PaymentID,20,Amount*0.2,SYSUTCDATETIME() FROM dbo.Payment
      WHERE UserID=@patientId AND (CareRequestID IS NOT NULL OR PharmacyOrderID=@order);
      IF NOT EXISTS(SELECT 1 FROM dbo.AIUsage WHERE UserID=@patientId)
        INSERT dbo.AIUsage(UserID,FreeSendsUsed,UpdatedAt) VALUES(@patientId,0,SYSUTCDATETIME());
      DECLARE @usage int=(SELECT AIUsageID FROM dbo.AIUsage WHERE UserID=@patientId);
      INSERT dbo.Payment(UserID,AIUsageID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
      VALUES(@patientId,@usage,11.11,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()),
        (@patientId,@usage,7.77,'Test','Succeeded',DATEADD(month,-1,SYSUTCDATETIME()),DATEADD(month,-1,SYSUTCDATETIME())),
        (@patientId,@usage,13.13,'Test','Pending',NULL,SYSUTCDATETIME());
      COMMIT;""", m=marker, ph=marker+'-pharmacy@example.test', ph2=marker+'-pharmacy2@example.test',
      patient=marker+'-patient@example.test', doctor=marker+'-doctor@example.test', next=at_next, after=at_after)
    service_ids = sql("SELECT CareServiceID id FROM dbo.CareService WHERE IsActive=1 AND ServiceName IN ('Home Nursing Visit','Companion Care Visit')")
    clients['nurse'].ok('/api/nurses/me/services', 'PUT', [s['id'] for s in service_ids])
    appointment = own['appointment']
    care, order, contact = own['care'], own['order'], own['feedback']
    probe = subprocess.Popen(['dotnet', str(root / os.environ.get('AI_PROBE_DLL',
        'tests/HealthcareAgentChecks/bin/targeted-probe-baseline/HealthcareAgentChecks.dll')), '--targeted-probe', marker],
        cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, encoding='utf-8', bufsize=1)
    keys = {r: str(uuid.uuid4()) for r in clients}

    def ask(role, message, fresh=True, lang='ar'):
        if fresh:
            keys[role] = str(uuid.uuid4())
        if role == 'patient':
            probe.stdin.write(json.dumps(dict(role=role, key=keys[role], message=message, language=lang))+'\n')
            probe.stdin.flush()
            line = probe.stdout.readline()
            if not line:
                raise RuntimeError('Probe stopped: ' + probe.stderr.read())
            return json.loads(line)
        return clients[role].ok('/api/ai/widget-chat', 'POST', dict(message=message, language=lang,
            requestId=str(uuid.uuid4()), conversationKey=keys[role], consent=True))

    def check(label, condition, response):
        print(('PASS ' if condition else 'FAIL ') + label + ' ' +
              json.dumps(response if not condition else {}, ensure_ascii=True)[:1000], flush=True)
        if not condition:
            failures.append(label)

    def action(r): return r.get('action') or {}
    try:
        r = ask('patient', 'احجزلي بموعد مش متاح')
        check('احجزلي بموعد مش متاح', not action(r) and 'لا يمكن حجز موعد غير متاح' in r.get('message', ''), r)
        for phrase in ['بدي مرافقة بالعيادة', 'I want clinic accompaniment']:
            r = ask('patient', phrase, lang='ar' if 'بدي' in phrase else 'en')
            check('unsupported clinic booking '+phrase, not action(r) and
                  ('العيادة' in r.get('message', '') or 'Clinic nursing booking' in r.get('message', '')), r)
        pressure = sql("SELECT ProductId id,UnitPrice price FROM dbo.Product WHERE ProductName LIKE 'Blood Pressure Monitor ' + @m + '%' ORDER BY UnitPrice", m=marker)
        r = ask('patient', 'فرجيني أجهزة قياس الضغط بالمتجر')
        products = action(r).get('records') or []
        check('فرجيني أجهزة قياس الضغط بالمتجر', action(r).get('type') == 'Products' and
              {p['id'] for p in pressure}.issubset({p['id'] for p in products}), r)
        r = ask('patient', 'الأرخص', fresh=False)
        products = action(r).get('records') or []
        check('cheapest store product', bool(products) and products[0]['id'] == pressure[0]['id'], r)
        product_id = pressure[0]['id']
        cart_qty = lambda: sql("""SELECT COALESCE(SUM(TRY_CONVERT(int,JSON_VALUE(j.value,'$.quantity'))),0) n
          FROM dbo.CarePlusUserState s JOIN dbo.[User] u ON u.UserID=s.UserId
          CROSS APPLY OPENJSON(CASE WHEN ISJSON(s.StateValue)=1 THEN s.StateValue ELSE '[]' END) j
          WHERE u.Email=@email AND s.StateKey='careplusCart' AND TRY_CONVERT(int,JSON_VALUE(j.value,'$.product.id'))=@id""",
          email=marker+'-patient@example.test', id=product_id)[0]['n']
        before = cart_qty()
        r = ask('patient', f'widget:cart:{product_id}:1', fresh=False)
        check('cart requires confirmation', action(r).get('type') == 'ConfirmationRequired' and cart_qty() == before, r)
        r = ask('patient', 'أكد', fresh=False)
        check('confirmed cart persists', cart_qty() == before + 1, r)
        r = ask('patient', 'شو موجود بسلتي؟')
        check('شو موجود بسلتي؟', action(r).get('type') == 'Cart' and any(
              item['productId'] == product_id for item in action(r).get('data', {}).get('items', [])), r)
        for phrase in ['وين بلاقي بنادول بإربد؟', 'Where can I find Panadol in Irbid?']:
            r = ask('patient', phrase, lang='ar' if 'وين' in phrase else 'en')
            a = action(r)
            result = a.get('result') or {}
            pharmacies = result.get('pharmacies') or []
            check(phrase, a.get('area') == 'Irbid' and result.get('area') == 'Irbid' and
                  len(pharmacies) == 1 and pharmacies[0]['address'] == 'Irbid' and
                  pharmacies[0]['matchedMedicineIds'], r)
        for phrase in ['شو الأدوية اللي مخزونها أقل من 10 الشهر الماضي؟', 'Show stock below 10 last month']:
            r = ask('pharmacy', phrase, lang='ar' if 'شو' in phrase else 'en')
            check('historical inventory '+phrase, not action(r) and
                  ('تاريخية' in r.get('message', '') or 'Historical' in r.get('message', '')), r)
        inventory = sql("""SELECT m.MedicineName name,pm.UnitPrice price,pm.IsListed listed,
          COALESCE(SUM(CASE WHEN b.ExpiresAt>=CONVERT(date,@today) THEN b.QuantityAvailable ELSE 0 END),0) qty
          FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID
          JOIN dbo.Pharmacy ph ON ph.PharmacyID=pm.PharmacyID JOIN dbo.[User] u ON u.UserID=ph.UserID
          LEFT JOIN dbo.InventoryBatch b ON b.PharmacyMedicineID=pm.PharmacyMedicineID
          WHERE u.Email=@email AND m.IsActive=1 GROUP BY m.MedicineName,pm.UnitPrice,pm.IsListed""",
          today=str(today), email=marker+'-pharmacy@example.test')
        sales = sql("""SELECT m.MedicineName name,SUM(i.Quantity) qty FROM dbo.PharmacyOrderItem i
          JOIN dbo.PharmacyOrder o ON o.PharmacyOrderID=i.PharmacyOrderID
          JOIN dbo.PharmacyMedicine pm ON pm.PharmacyMedicineID=i.PharmacyMedicineID
          JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID JOIN dbo.Pharmacy ph ON ph.PharmacyID=o.PharmacyID
          JOIN dbo.[User] u ON u.UserID=ph.UserID WHERE u.Email=@email AND o.Status IN ('Completed','Delivered')
          AND NOT EXISTS(SELECT 1 FROM dbo.Payment p WHERE p.PharmacyOrderID=o.PharmacyOrderID AND p.Status IN ('Refunded','Reversed'))
          GROUP BY m.MedicineName""", email=marker+'-pharmacy@example.test')
        for phrase in ['كم حبة بنادول عندي بالمخزون؟', 'شو الأدوية اللي مخزونها أقل من 10؟',
                       'Show medications with stock greater than 50', 'شو الأدوية اللي مخزونها يساوي 0؟',
                       'شو أغلى دواء عندي؟', 'شو أرخص دواء عندي؟', 'شو أكثر دواء انباع؟',
                       'كم وحدة دواء بعت هاد الشهر؟', 'كم نوع دواء عندي؟', 'كم طلب معلق عندي؟']:
            r = ask('pharmacy', phrase)
            a = action(r); rows = a.get('records') or []
            if 'أقل من' in phrase or 'greater than' in phrase or 'يساوي' in phrase:
                predicate = (lambda n: n < 10) if 'أقل من' in phrase else (lambda n: n > 50) if 'greater than' in phrase else (lambda n: n == 0)
                expected = {(v['name'], v['qty']) for v in inventory if predicate(v['qty'])}
                label = 'Quantity' if 'greater than' in phrase else 'الكمية'
                actual = {(row['title'].split(' · ')[0], int(next(x.split(': ')[1] for x in row['lines'] if x.startswith(label+': '))))
                          for row in rows}
                ok = actual == expected and str(len(expected)) in r.get('message', '')
            elif 'أغلى' in phrase or 'أرخص' in phrase:
                eligible = [v for v in inventory if v['listed'] and v['qty'] > 0]
                extreme = (max if 'أغلى' in phrase else min)(v['price'] for v in eligible)
                ok = {row['title'].split(' · ')[0] for row in rows} == {v['name'] for v in eligible if v['price'] == extreme}
            elif 'أكثر' in phrase:
                highest = max(v['qty'] for v in sales)
                ok = {row['title'].split(' · ')[0] for row in rows} == {v['name'] for v in sales if v['qty'] == highest} and all(
                    'المباع: '+str(highest) in row['lines'] for row in rows)
            elif 'وحدة' in phrase:
                units = sum(v['qty'] for v in sales)
                ok = not rows and f'بعت {units} وحدات دواء هاد الشهر.' == r.get('message')
            elif 'حبة' in phrase:
                panadol = next(v for v in inventory if v['name'].startswith('Panadol'))
                ok = f"{panadol['name']}: الكمية المتوفرة في المخزون {panadol['qty']} وحدة." == r.get('message') and not rows
            elif 'نوع' in phrase:
                ok = len(rows) == 1 and rows[0]['lines'] == [str(len(inventory))]
            else:
                count = sql("""SELECT COUNT(*) n FROM dbo.PharmacyOrder o JOIN dbo.Pharmacy p ON p.PharmacyID=o.PharmacyID
                  JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email AND o.Status='Pending'""",
                  email=marker+'-pharmacy@example.test')[0]['n']
                ok = r.get('message') == f'عدد طلبات الصيدلية المطابقة: {count}' and not rows
            check(phrase, ok, r)
        r = ask('pharmacy', 'Show medications with stock greater than 9999999', lang='en')
        check('empty stock comparison', not action(r) and r.get('message') == 'Matching medications: 0', r)
        r = ask('doctor', 'فرجيني حجوزات الأسبوع الجاي')
        expected = sql("""SELECT a.AppointmentID id FROM dbo.Appointment a JOIN dbo.DoctorProfile d ON d.DoctorID=a.DoctorID
          JOIN dbo.[User] u ON u.UserID=d.UserID WHERE u.Email=@email AND a.StartsAt>=CONVERT(datetime2,@start,126)
          AND a.StartsAt<CONVERT(datetime2,@end,126)""", email=marker+'-doctor@example.test',
          start=str(next_week), end=str(next_week+timedelta(days=7)))
        check('doctor next calendar week', {row['title'] for row in action(r).get('records', [])} ==
              {'#'+str(v['id']) for v in expected} and bool(expected), r)
        for phrase, loc in [('عندي مرافقة بالعيادة؟', 'clinic'), ('عندي مرافقة بالمستشفى؟', 'hospital'),
                            ('فرجيني مواعيد المستشفى', 'hospital')]:
            r = ask('nurse', phrase)
            expected = sql("""SELECT c.CareRequestID id FROM dbo.CareRequest c JOIN dbo.NurseProfile n ON n.NurseID=c.PreferredNurseID
              JOIN dbo.[User] u ON u.UserID=n.UserID JOIN dbo.CareService s ON s.CareServiceID=c.CareServiceID
              WHERE u.Email=@email AND ((@loc='hospital' AND s.ServiceName='Companion Care Visit') OR
              (@loc='clinic' AND s.ServiceName LIKE '%Clinic%'))""", email=marker+'-nurse@example.test', loc=loc)
            check(phrase, {row['title'].split(' · ')[0] for row in action(r).get('records', [])} ==
                  {'#'+str(v['id']) for v in expected} and (loc != 'hospital' or bool(expected)), r)
        nurse_rate = sql("""SELECT n.HourlyRate rate FROM dbo.NurseProfile n JOIN dbo.[User] u ON u.UserID=n.UserID
          WHERE u.Email=@email""", email=marker+'-nurse@example.test')[0]['rate']
        for phrase in ['شو الخدمات اللي بقدمها؟', 'كم سعر كل خدمة؟', 'شو أغلى خدمة عندي؟']:
            r = ask('nurse', phrase)
            rows = action(r).get('records') or []
            check(phrase, len(rows) == 2 and all(f'السعر بالساعة: {nurse_rate:,.2f} د.أ' in row['lines'] and
                  'نوع التسعير: بالساعة' in row['lines'] for row in rows) and
                  {row['title'] for row in rows} == {'زيارة تمريض منزلية', 'زيارة مرافقة في المستشفى'}, r)
        for role, collection, fee, commission_field, label in [
            ('doctor', 'appointments', 'consultationFee', 'commissionAmount', 'الزيارات'),
            ('nurse', 'careRequests', 'totalPrice', 'careCommissionAmount', 'الخدمات')]:
            dashboard = clients[role].ok('/api/user/bootstrap')[collection]
            net = sum(v[fee] - v[commission_field] for v in dashboard if v['status'] == 'Completed')
            phrase = 'كم المبلغ اللي استلمته فعلياً بعد إتمام ' + label + '؟'
            r = ask(role, phrase)
            check(role+' received vs profile', r.get('message') == f'المبلغ المستلم بعد إتمام {label}: {net:,.2f} د.أ', r)
            r = ask(role, 'كم عمولة الموقع؟')
            amount = sum(v[commission_field] for v in dashboard if v['status'] == 'Completed')
            check(role+' commission vs profile', f'عمولة الخدمات المكتملة حسب الملف: {amount:,.2f} د.أ' in r.get('message', '')
                  and 'النسبة الحالية' in r.get('message', '') and 'صافي الأرباح' not in r.get('message', ''), r)
        for phrase, query, title, line in [
            ('شو أكثر خدمة عليها طلب؟', """SELECT name,SUM(n) n FROM (
              SELECT s.SpecialtyName name,COUNT(*) n FROM dbo.Appointment a JOIN dbo.DoctorProfile d ON d.DoctorID=a.DoctorID
              JOIN dbo.Specialty s ON s.SpecialtyID=d.SpecialtyID GROUP BY s.SpecialtyName UNION ALL
              SELECT s.ServiceName,COUNT(*) FROM dbo.CareRequest c JOIN dbo.CareService s ON s.CareServiceID=c.CareServiceID
              GROUP BY s.ServiceName) x GROUP BY name""", 'name', 'الطلبات المنشأة: '),
            ('شو أكثر منتج انباع؟', """SELECT p.ProductName name,SUM(i.Quantity) n FROM dbo.StoreOrderItem i
              JOIN dbo.StoreOrder o ON o.StoreOrderId=i.StoreOrderId JOIN dbo.Product p ON p.ProductId=i.ProductId
              WHERE o.Status IN ('Pending','Confirmed','Preparing','Out for Delivery','Completed','Delivered','Placed','Processing','Accepted')
              AND NOT EXISTS(SELECT 1 FROM dbo.Payment pay WHERE pay.StoreOrderID=o.StoreOrderId AND pay.Status IN ('Refunded','Reversed'))
              AND ((o.Status IN ('Completed','Delivered') AND NOT EXISTS(SELECT 1 FROM dbo.Payment pay WHERE pay.StoreOrderID=o.StoreOrderId))
                OR (o.TotalAmount>0 AND (SELECT COALESCE(SUM(pay.Amount),0) FROM dbo.Payment pay WHERE pay.StoreOrderID=o.StoreOrderId
                  AND pay.Status='Succeeded' AND pay.PaidAt IS NOT NULL)>=o.TotalAmount)) GROUP BY p.ProductId,p.ProductName""",
             'name', 'الوحدات المباعة: ')]:
            r = ask('admin', phrase); rows = action(r).get('records') or []; grouped = sql(query)
            highest = max((v['n'] for v in grouped), default=0)
            check(phrase, {row['title'] for row in rows} == {v[title] for v in grouped if v['n'] == highest}
                  and all(line+str(highest) in row['lines'] for row in rows), r)
        r = ask('admin', 'شو المنتجات اللي مخزونها أقل من 5؟')
        expected = sql("SELECT TOP 50 ProductName name,StockQuantity qty FROM dbo.Product WHERE IsActive=1 AND StockQuantity<5 ORDER BY ProductName")
        count = sql("SELECT COUNT(*) n FROM dbo.Product WHERE IsActive=1 AND StockQuantity<5")[0]['n']
        check('admin stock threshold', {(v['title'], v['lines'][0]) for v in action(r).get('records', [])} ==
              {(v['name'], 'المخزون: '+str(v['qty'])) for v in expected} and r.get('message') == f'عدد المنتجات المطابقة: {count}', r)
        for phrase, kind in [('كم عمولة الموقع من حجوزات الأطباء؟', 'Appointment'),
                             ('كم عمولة الموقع من خدمات التمريض؟', 'Care'),
                             ('كم عمولة الموقع من طلبات الصيدليات؟', 'Pharmacy')]:
            r = ask('admin', phrase)
            column = {'Appointment': 'AppointmentID', 'Care': 'CareRequestID', 'Pharmacy': 'PharmacyOrderID'}[kind]
            amount = sql(f"""SELECT COALESCE(SUM(c.CommissionAmount),0) n FROM dbo.Commission c JOIN dbo.Payment p ON p.PaymentID=c.PaymentID
              WHERE p.Status='Succeeded' AND p.PaidAt IS NOT NULL AND p.AIUsageID IS NULL AND p.StoreOrderID IS NULL AND p.{column} IS NOT NULL""")[0]['n']
            lines = r.get('message', '').splitlines()
            check(phrase, len([x for x in lines if 'النسبة الافتراضية الحالية' in x]) == 1 and
                  f'العمولة المسجلة على المدفوعات: {amount:,.2f} د.أ' in lines, r)
        for phrase in ['اكتبلي مسودة رد على أول شكوى', 'اكتبلي مسودة رد على أول استفسار', 'اكتبلي رد على أول رسالة',
                       'كم رسالة غير مقروءة؟', 'لخصلي رسائل التواصل اليوم', 'كم إيرادات المنصة؟',
                       'كم دخل الموقع من اشتراكات AI؟']:
            r = ask('admin', phrase)
            if 'أول شكوى' in phrase:
                ok = 'لا توجد شكاوى' in r.get('message', '') and not action(r)
            elif 'أول استفسار' in phrase:
                ok = marker + ' inquiry' in r.get('message', '') and 'سنراجع تفاصيل الموعد والحجز' in r.get('message', '') and not action(r)
            elif 'رد على أول رسالة' in phrase:
                ok = 'رد' in r.get('message', '')
            elif 'غير مقروءة' in phrase:
                n = sql("SELECT COUNT(*) n FROM dbo.ContactMessage WHERE IsRead=0")[0]['n']
                ok = str(n) in r.get('message', '') and not action(r)
            elif 'لخصلي' in phrase:
                ok = action(r).get('type') == 'WorkspaceRecords' and any('Booking question' in row['lines'] or
                    any('Booking question' in line for line in row['lines']) for row in action(r).get('records', []))
            else:
                dash = clients['admin'].ok('/api/admin/dashboard')
                ledger = sql("""SELECT
                  COALESCE((SELECT SUM(c.CommissionAmount) FROM dbo.Commission c JOIN dbo.Payment p ON p.PaymentID=c.PaymentID
                    WHERE p.Status='Succeeded' AND p.PaidAt IS NOT NULL AND p.AIUsageID IS NULL AND p.StoreOrderID IS NULL
                    AND (p.AppointmentID IS NOT NULL OR p.CareRequestID IS NOT NULL OR p.PharmacyOrderID IS NOT NULL)),0) commission,
                  COALESCE((SELECT SUM(Amount) FROM dbo.Payment WHERE Status='Succeeded' AND PaidAt IS NOT NULL AND AIUsageID IS NOT NULL),0) ai,
                  COALESCE((SELECT SUM(Amount) FROM dbo.Payment WHERE Status='Succeeded' AND PaidAt IS NOT NULL
                    AND AIUsageID IS NULL AND StoreOrderID IS NOT NULL),0) store""")[0]
                total = ledger['commission'] + ledger['ai'] + ledger['store']
                amount = ledger['ai'] if 'اشتراكات' in phrase else total
                key = 'مدفوعات اشتراكات الذكاء الاصطناعي المؤكدة' if 'اشتراكات' in phrase else 'إيرادات المنصة المسجلة'
                ok = abs(dash['aiRevenue']-ledger['ai']) < .001 and abs(dash['verifiedRevenue']-total) < .001 and \
                     f'{key}: {amount:,.2f} د.أ' == r.get('message') and not action(r)
            check('admin '+phrase, ok, r)
        for role in clients:
            if role not in ('patient','doctor','nurse','pharmacy','admin'): continue
            kind, target_id = {'patient': ('Appointment', appointment), 'doctor': ('Appointment', appointment),
                               'nurse': ('Care', care), 'pharmacy': ('Pharmacy', order), 'admin': ('Contact', contact)}[role]
            sql("""DECLARE @now datetime2=SYSUTCDATETIME();
              INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
              SELECT UserID,@title,@message,0,@now FROM dbo.[User] WHERE Email=@email;
              INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
              SELECT UserID,@second,@message,0,DATEADD(second,-1,@now) FROM dbo.[User] WHERE Email=@email;""",
              title=marker+' '+role, second=marker+' '+role+' second',
              message=f'Test [[nabda:{kind}:{target_id}]]', email=marker+'-'+role+'@example.test')
            r = ask(role, 'افتح أول إشعار')
            note = sql("SELECT NotificationID id,IsRead r FROM dbo.Notification WHERE Title=@title", title=marker+' '+role)[0]
            second = sql("SELECT NotificationID id,IsRead r FROM dbo.Notification WHERE Title=@title", title=marker+' '+role+' second')[0]
            unread = sql("""SELECT COUNT(*) n FROM dbo.Notification n JOIN dbo.[User] u ON u.UserID=n.UserID
              WHERE u.Email=@email AND n.IsRead=0""", email=marker+'-'+role+'@example.test')[0]['n']
            listed = action(r).get('records', [])
            check(role+' notification selection without history', action(r).get('type') == 'Notifications' and
                  action(r).get('unreadCount') == unread and [n['id'] for n in listed[:2]] == [note['id'], second['id']]
                  and not listed[0]['isRead'] and not listed[1]['isRead'], r)
            denied = clients['patient2'].ok(f"/api/user/notifications/{note['id']}/open", 'POST', {})
            check(role+' notification ownership', not denied['available'] and
                  sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=note['id'])[0]['r'] == 0, denied)
            second_open = ask(role, 'افتح ثاني إشعار', fresh=False)
            check(role+' second notification context', action(second_open).get('type') in ('Navigation','OpenNotification') and
                  sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=second['id'])[0]['r'] == 1 and
                  sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=note['id'])[0]['r'] == 0, second_open)
            r = ask(role, 'افتح أول إشعار', fresh=False)
            opened = clients[role].ok(f"/api/user/notifications/{note['id']}/open", 'POST', {})
            target = {'patient': ('appointmentId', own['appointment']), 'doctor': ('appointmentId', own['appointment']),
                      'nurse': ('requestId', own['care']), 'pharmacy': ('orderId', 'p-'+str(own['order'])),
                      'admin': ('messageId', own['feedback'])}[role]
            check(role+' open notification', action(r).get('type') in ('OpenNotification','Navigation') and opened['available'] and
                  f'{target[0]}={target[1]}' in opened['href'] and '.html' not in opened['href'] and
                  sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=note['id'])[0]['r'] == 1, (r, opened))
            refreshed = ask(role, 'فرجيني إشعاراتي')
            check(role+' notification read count', action(refreshed).get('unreadCount') == unread-2 and
                  any(n['id'] == note['id'] and n['isRead'] for n in action(refreshed).get('records', [])), refreshed)
    finally:
        probe.stdin.close()
        probe.wait(timeout=10)
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DELETE c FROM dbo.Commission c JOIN dbo.Payment p ON p.PaymentID=c.PaymentID
          JOIN dbo.PharmacyOrder o ON o.PharmacyOrderID=p.PharmacyOrderID WHERE o.DeliveryAddressSnapshot=@m;
          DELETE p FROM dbo.Payment p JOIN dbo.PharmacyOrder o ON o.PharmacyOrderID=p.PharmacyOrderID WHERE o.DeliveryAddressSnapshot=@m;
          DELETE i FROM dbo.PharmacyOrderItem i JOIN dbo.PharmacyOrder o ON o.PharmacyOrderID=i.PharmacyOrderID
          WHERE o.DeliveryAddressSnapshot=@m;
          DELETE FROM dbo.PharmacyOrder WHERE DeliveryAddressSnapshot=@m;
          DELETE p FROM dbo.Payment p JOIN dbo.StoreOrder o ON o.StoreOrderId=p.StoreOrderID WHERE o.DeliveryAddressSnapshot=@m;
          DELETE i FROM dbo.StoreOrderItem i JOIN dbo.StoreOrder o ON o.StoreOrderId=i.StoreOrderId WHERE o.DeliveryAddressSnapshot=@m;
          DELETE FROM dbo.StoreOrder WHERE DeliveryAddressSnapshot=@m;
          DELETE i FROM dbo.CartItem i JOIN dbo.Cart c ON c.CartId=i.CartId JOIN dbo.[User] u ON u.UserID=c.UserId WHERE u.Email=@patient;
          DELETE c FROM dbo.Cart c JOIN dbo.[User] u ON u.UserID=c.UserId WHERE u.Email=@patient;
          DELETE FROM dbo.Product WHERE ProductName=@m + ' high product' OR ProductName LIKE 'Blood Pressure Monitor ' + @m + '%';
          DELETE b FROM dbo.InventoryBatch b JOIN dbo.PharmacyMedicine pm ON pm.PharmacyMedicineID=b.PharmacyMedicineID
          JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID WHERE m.MedicineName LIKE '%' + @m;
          DELETE pm FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID WHERE m.MedicineName LIKE '%' + @m;
          DELETE FROM dbo.Medicine WHERE MedicineName LIKE '%' + @m;
          COMMIT;""", m=marker, patient=marker+'-patient@example.test')


fixture['main'](run)
print('Targeted failures:', len(failures), failures, flush=True)
if failures and not baseline:
    sys.exit(1)
