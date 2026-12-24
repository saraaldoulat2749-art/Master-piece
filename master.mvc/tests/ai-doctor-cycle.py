"""Doctor-cycle checks against disposable rows in CarePlusSystemDB_Test only."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
import os
import re
import runpy
import subprocess
import uuid

fixture = runpy.run_path(str(Path(__file__).with_name("ai-role-integration.py")))
sql = fixture["sql"]
results = []


def check(condition, detail):
    if not condition:
        raise AssertionError(detail)


def scenario(name, fn):
    try:
        fn()
        results.append((name, "PASS"))
    except Exception as error:
        results.append((name, "FAIL: " + str(error)))


def run(base, marker, password, clients, own, other):
    # Jordan has UTC+03:00 year-round for the dates exercised by this test.
    today = (datetime.now(timezone.utc) + timedelta(hours=3)).date()
    tomorrow = today + timedelta(days=1)
    after = today + timedelta(days=2)
    sql("""SET XACT_ABORT ON;
      INSERT dbo.Appointment(PatientUserID,DoctorID,StartsAt,EndsAt,ConsultationFee,DepositAmount,Status,CreatedAt)
      SELECT u.UserID,d.DoctorID,CONVERT(datetime2,v.at,126),DATEADD(minute,30,CONVERT(datetime2,v.at,126)),30,6,v.status,SYSUTCDATETIME()
      FROM dbo.[User] u CROSS JOIN dbo.DoctorProfile d JOIN dbo.[User] du ON du.UserID=d.UserID
      CROSS JOIN (VALUES (@today,'Completed'),(@tomorrow,'Pending'),(@second,'Pending'),(@after,'Pending')) v(at,status)
      WHERE u.Email=@patient AND du.Email=@doctor;""",
        today=str(today) + "T01:00:00", tomorrow=str(tomorrow) + "T10:00:00",
        second=str(tomorrow) + "T11:00:00", after=str(after) + "T10:00:00",
        patient=marker + "-patient@example.test", doctor=marker + "-doctor@example.test")
    keys = {role: str(uuid.uuid4()) for role in clients}

    def chat(role, text):
        return clients[role].ok("/api/ai/widget-chat", "POST", dict(message=text, language="ar",
            requestId=str(uuid.uuid4()), conversationKey=keys[role], consent=True))

    def action(role, name, parameters):
        return clients[role].ok("/api/ai/action", "POST", dict(action=name, parameters=parameters,
            requestId=str(uuid.uuid4())))

    def dates():
        for phrase, day in [("اليوم", today), ("بكرا", tomorrow), ("بعد بكرا", after)]:
            expected = sql("""SELECT a.AppointmentID id FROM dbo.Appointment a
                JOIN dbo.DoctorProfile d ON d.DoctorID=a.DoctorID JOIN dbo.[User] u ON u.UserID=d.UserID
                WHERE u.Email=@doctor AND CAST(a.StartsAt AS date)=CONVERT(date,@day,126)""",
                doctor=marker + "-doctor@example.test", day=str(day))
            reply = chat("doctor", "اعرض مواعيدي " + phrase)
            ids = [int(re.match(r"#(\d+)", row["title"])[1]) for row in reply["action"]["records"]]
            check(set(ids) == {r["id"] for r in expected}, phrase + " returned wrong records")
        result = chat("doctor", "كم موعد عندي بكرا؟")
        expected = sql("""SELECT COUNT(*) n FROM dbo.Appointment a JOIN dbo.DoctorProfile d ON d.DoctorID=a.DoctorID
          JOIN dbo.[User] u ON u.UserID=d.UserID WHERE u.Email=@doctor AND CAST(a.StartsAt AS date)=CONVERT(date,@day,126)""",
          doctor=marker + "-doctor@example.test", day=str(tomorrow))[0]["n"]
        check(str(expected) in result["message"] and not result.get("action"), "count must return exact total only")
        for phrase, start, end in [
            ("هاد الأسبوع", today - timedelta(days=(today.weekday()+1) % 7), today - timedelta(days=(today.weekday()+1) % 7) + timedelta(days=7)),
            ("هاد الشهر", today.replace(day=1), (today.replace(day=28) + timedelta(days=4)).replace(day=1))]:
            expected = sql("""SELECT a.AppointmentID id FROM dbo.Appointment a JOIN dbo.DoctorProfile d ON d.DoctorID=a.DoctorID
              JOIN dbo.[User] u ON u.UserID=d.UserID WHERE u.Email=@doctor AND a.StartsAt>=CONVERT(datetime2,@start,126)
              AND a.StartsAt<CONVERT(datetime2,@end,126)""", doctor=marker + "-doctor@example.test", start=str(start), end=str(end))
            reply = chat("doctor", "اعرض مواعيدي " + phrase)
            ids = [int(re.match(r"#(\d+)", row["title"])[1]) for row in reply["action"]["records"]]
            check(set(ids) == {r["id"] for r in expected}, phrase + " returned wrong records")

    def contextual():
        listed = chat("doctor", "اعرض مواعيدي بكرا")["action"]["records"]
        ids = [int(re.match(r"#(\d+)", row["title"])[1]) for row in listed]
        check(len(ids) >= 2, "need two pending fixtures")
        first = chat("doctor", "اقبل أول حجز")
        check(first.get("action", {}).get("type") == "ConfirmationRequired", "accept confirmation")
        before = sql("SELECT Status FROM dbo.Appointment WHERE AppointmentID=@id", id=ids[0])[0]["Status"]
        check(before == "Pending", "changed before confirmation")
        chat("doctor", "أكد")
        check(sql("SELECT Status FROM dbo.Appointment WHERE AppointmentID=@id", id=ids[0])[0]["Status"] == "Accepted", "accepted in SQL")
        dashboard = clients["doctor"].ok("/api/user/bootstrap")["appointments"]
        check(any(str(a["id"]) == str(ids[0]) and a["status"] == "Accepted" for a in dashboard), "accepted on dashboard")
        chat("doctor", "اعرض مواعيدي بكرا")
        reply = chat("doctor", "ارفض الحجز الثاني")
        check("سبب" in reply["message"], "rejection reason requested")
        reply = chat("doctor", "السبب عدم التوفر")
        check(reply.get("action", {}).get("type") == "ConfirmationRequired", "reject confirmation")
        chat("doctor", "أكد")
        check(sql("SELECT Status FROM dbo.Appointment WHERE AppointmentID=@id", id=ids[1])[0]["Status"] == "Rejected", "rejected in SQL")
        dashboard = clients["doctor"].ok("/api/user/bootstrap")["appointments"]
        check(any(str(a["id"]) == str(ids[1]) and a["status"] == "Rejected" for a in dashboard), "rejected on dashboard")

    def selection_without_history():
        for role, entity, phrase, table, field, target in [
            ("doctor", "appointment", "اقبل أول حجز", "Appointment", "AppointmentID", "appointment"),
            ("nurse", "request", "اقبل أول طلب", "CareRequest", "CareRequestID", "care"),
            ("pharmacy", "order", "اقبل أول طلب", "PharmacyOrder", "PharmacyOrderID", "order")]:
            previous_key = keys[role]
            try:
                keys[role] = str(uuid.uuid4())
                reply = chat(role, phrase)
                selection = reply.get("action", {})
                check(selection.get("type") == "WorkspaceSelection", role + " selection without history: " + str(reply))
                choices = [r["id"] for r in selection["records"]]
                check(own[target] in choices and other[target] not in choices, role + " authorized choices")
                chosen = own[target]
                prepared = chat(role, f"accept {entity} {chosen}")
                check(prepared.get("action", {}).get("type") == "ConfirmationRequired", role + " selection requires confirmation")
                check(sql(f"SELECT Status s FROM dbo.{table} WHERE {field}=@id", id=chosen)[0]["s"] == "Pending",
                      role + " no write before confirmation")
                chat(role, "إلغاء")
            finally:
                keys[role] = previous_key

    def schedule():
        for role, phrase, table, join, field in [
            ("doctor", "شو ساعات دوامي", "DoctorSchedule", "DoctorProfile", "DoctorID"),
            ("nurse", "شو ساعات دوامي", "NurseSchedule", "NurseProfile", "NurseID")]:
            expected = sql(f"""SELECT CONVERT(varchar(5),s.StartTime,108) a,CONVERT(varchar(5),s.EndTime,108) b FROM dbo.{table} s JOIN dbo.{join} p ON p.{field}=s.{field}
              JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email""", email=marker + "-" + role + "@example.test")
            rows = chat(role, phrase)["action"]["records"]
            check(len(rows) == len(expected), role + " schedule count")
            check(sorted(r["lines"][0] for r in rows) == sorted(f"{r['a']} – {r['b']}" for r in expected), role + " schedule hours")

    def finances():
        # Mark only disposable fixture records completed; payment values remain separate.
        sql("""UPDATE c SET Status='Completed' FROM dbo.CareRequest c JOIN dbo.[User] u ON u.UserID=c.PatientUserID WHERE u.Email=@patient;
          UPDATE o SET Status='Completed' FROM dbo.PharmacyOrder o JOIN dbo.[User] u ON u.UserID=o.PatientUserID WHERE u.Email=@patient;""",
          patient=marker + "-patient@example.test")
        for role, name in [("doctor", "DoctorWorkspace"), ("nurse", "NurseWorkspace"),
                           ("pharmacy", "PharmacyWorkspace"), ("admin", "AdminWorkspace")]:
            data = action(role, name, dict(section="finance", language="en", period="month"))["data"][0]["lines"]
            if role == "admin":
                check(any(x.startswith("Collected payments:") for x in data), "admin collected payments label")
            else:
                check(any(x.startswith("Collected payments:") for x in data), role + " collected label")
                check(any(x.startswith("Outstanding balance:") for x in data), role + " balance label")
            ar = chat(role, "كم ربحت هاد الشهر")
            check(not ar.get("action") and ("صافي" in ar["message"] or "إيرادات" in ar["message"] or
                  role == "admin" and "عمولة المنصة" in ar["message"]),
                  role + " direct Arabic earnings: " + str(ar))
            if role == "doctor":
                rate = sql("""SELECT TOP 1 RatePercent rate FROM dbo.CommissionRule WHERE IsActive=1 AND EffectiveFrom<=SYSUTCDATETIME()
                  AND ServiceType='Appointment' AND (ProviderUserID IS NULL OR ProviderUserID=(SELECT UserID FROM dbo.[User] WHERE Email=@email))
                  ORDER BY CASE WHEN ProviderUserID IS NULL THEN 1 ELSE 0 END,EffectiveFrom DESC,CommissionRuleID DESC""",
                  email=marker + "-doctor@example.test")
                rate = float(rate[0]["rate"]) if rate else 20
                commission = round(30 * rate / 100 + 1e-9, 2)
                check(f"Estimated commission on completed services: {commission:.2f} JOD" in data, "doctor commission")
                check(f"Estimated provider net: {30-commission:.2f} JOD" in data, "doctor net")
        # Compare the same completed fixture records with the dashboard projection.
        for role, section, collection, record_id, commission_field, total_field in [
            ("doctor", "DoctorWorkspace", "appointments", None, "commissionAmount", "consultationFee"),
            ("nurse", "NurseWorkspace", "careRequests", own["care"], "careCommissionAmount", "totalPrice"),
            ("pharmacy", "PharmacyWorkspace", "orders", "p-" + str(own["order"]), "customerCommissionAmount", "total")]:
            dashboard = clients[role].ok("/api/user/bootstrap")[collection]
            if record_id is None:
                completed = [r for r in dashboard if r["status"] == "Completed"]
                check(len(completed) == 1, "doctor completed fixture")
                row = completed[0]
            else:
                row = next(r for r in dashboard if str(r["id"]) == str(record_id))
            data = action(role, section, dict(section="finance", language="en", period="all"))["data"][0]["lines"]
            commission = float(row[commission_field])
            net = float(row[total_field]) - (0 if role == "pharmacy" else commission)
            commission_label = "Estimated platform commission charged to customer" if role == "pharmacy" else "Estimated commission on completed services"
            net_label = "Pharmacy net earnings before costs" if role == "pharmacy" else "Estimated provider net"
            check(f"{commission_label}: {commission:.2f} JOD" in data, role + " dashboard commission")
            check(f"{net_label}: {net:.2f} JOD" in data, role + " dashboard net")
        start = datetime(today.year, today.month, 1, tzinfo=timezone(timedelta(hours=3)))
        end = (start.replace(day=28) + timedelta(days=4)).replace(day=1)
        bounds = dict(start=start.astimezone(timezone.utc).replace(tzinfo=None).isoformat(),
                      end=end.astimezone(timezone.utc).replace(tzinfo=None).isoformat())
        ledger = sql("""SELECT COALESCE(SUM(p.Amount),0) collected FROM dbo.Payment p
          WHERE p.Status='Succeeded' AND p.PaidAt>=CONVERT(datetime2,@start,126) AND p.PaidAt<CONVERT(datetime2,@end,126);
          SELECT COALESCE(SUM(c.CommissionAmount),0) commission FROM dbo.Commission c JOIN dbo.Payment p ON p.PaymentID=c.PaymentID
          WHERE p.Status='Succeeded' AND (p.AppointmentID IS NOT NULL OR p.CareRequestID IS NOT NULL OR p.PharmacyOrderID IS NOT NULL)
          AND p.PaidAt>=CONVERT(datetime2,@start,126) AND p.PaidAt<CONVERT(datetime2,@end,126);""", **bounds)
        data = action("admin", "AdminWorkspace", dict(section="finance", language="en", period="month"))["data"][0]["lines"]
        check(f"Collected payments: {float(ledger[0]['collected']):,.2f} JOD" in data, "admin ledger collected")
        check(f"Platform commissions: {float(ledger[1]['commission']):,.2f} JOD" in data, "admin ledger commission")
        commission_reply = chat("admin", "كم عمولة الموقع")
        check(not commission_reply.get("action") and "النسبة الافتراضية الحالية" in commission_reply["message"]
              and "العمولة المسجلة على المدفوعات" in commission_reply["message"], "admin commission intent: " + str(commission_reply))

        # Provider earnings follow the profile's completed-service calculation,
        # separately from the payment-date cash ledger above.
        for role, collection, fee, commission_field in [
            ("doctor", "appointments", "consultationFee", "commissionAmount"),
            ("nurse", "careRequests", "totalPrice", "careCommissionAmount")]:
            dashboard = clients[role].ok("/api/user/bootstrap")[collection]
            eligible = [r for r in dashboard if r["status"] == "Completed" and r["date"].startswith(str(today)[:7])]
            net = sum(float(r[fee]) - float(r[commission_field]) for r in eligible)
            message = chat(role, "كم ربحت هاد الشهر؟")["message"]
            check(f"{net:,.2f} د.أ" in message and "صافي الخدمات المكتملة حسب الملف" in message,
                  role + " direct profile net: " + message)
            received = chat(role, "كم المبلغ اللي استلمته فعلياً؟")["message"]
            received_label = "المبلغ المستلم بعد إتمام " + ("الزيارات" if role == "doctor" else "الخدمات")
            check(received == f"{received_label}: {net:,.2f} د.أ", role + " received profile meaning")
            commission = chat(role, "كم عمولة الموقع؟")["message"]
            check("النسبة الحالية" in commission and "عمولة الخدمات المكتملة حسب الملف" in commission and "صافي الأرباح" not in commission,
                  role + " direct commission: " + commission)

    def notifications():
        roles = {"patient": ("Appointment", own["appointment"]), "doctor": ("Appointment", own["appointment"]),
                 "nurse": ("Care", own["care"]), "pharmacy": ("Pharmacy", own["order"]), "admin": ("Contact", own["feedback"])}
        for role, (kind, target) in roles.items():
            title = marker + " " + role
            sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
              SELECT UserID,@title,@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@email""",
              title=title, message=f"Test [[nabda:{kind}:{target}]]", email=marker + "-" + role + "@example.test")
            nid = sql("SELECT NotificationID id FROM dbo.Notification WHERE Title=@title", title=title)[0]["id"]
            status, denied = clients["patient2"].call(f"/api/user/notifications/{nid}/open", "POST", {})
            check(status == 200 and denied["available"] is False, role + " foreign notification denied")
            check(sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=nid)[0]["r"] == 0, role + " not marked by another user")
            if role == "patient":
                bootstrap = clients[role].ok("/api/user/bootstrap")
                check(any(str(n["id"]) == str(nid) and not n.get("readAt") for n in bootstrap["notifications"]), "patient notification list")
                status, response = clients[role].call("/api/ai/widget-chat", "POST", dict(message="فرجيني إشعاراتي",
                    language="ar", requestId=str(uuid.uuid4()), conversationKey=keys[role], consent=True))
                if status != 200:
                    missing = sql("SELECT CASE WHEN OBJECT_ID(N'dbo.AIUsageRequest',N'U') IS NULL THEN 1 ELSE 0 END missing")[0]["missing"]
                    outcome = "BLOCKED: HTTP 503, AIUsageRequest missing" if status == 503 and missing else f"FAIL: HTTP {status}"
                    results.append(("Patient chatbot notifications", outcome))
                else:
                    check(response.get("action", {}).get("type") == "Notifications", "patient chat cards")
                    results.append(("Patient chatbot notifications", "PASS"))
            else:
                data = action(role, "WorkspaceNotifications", dict(language="ar"))["data"]
                check(data["unreadCount"] >= 1 and any(n["id"] == nid and not n["isRead"] for n in data["records"]), role + " notification list")
                reply = chat(role, "فرجيني إشعاراتي")
                check(reply.get("action", {}).get("type") == "Notifications", role + " chat cards")
            status, opened = clients[role].call(f"/api/user/notifications/{nid}/open", "POST", {})
            check(status == 200 and opened["available"] and "index.html" not in opened["href"], role + " authorized link")
            check(clients[role].call(opened["href"])[0] == 200, role + " destination")
            check(sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=nid)[0]["r"] == 1, role + " read persisted")

    def legacy_notifications():
        text = marker + " legacy"
        sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
          SELECT UserID,'New care request',@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@email""",
          message=text, email=marker + "-nurse@example.test")
        nid = sql("SELECT NotificationID id FROM dbo.Notification WHERE Message=@message", message=text)[0]["id"]
        opened = clients["nurse"].ok(f"/api/user/notifications/{nid}/open", "POST", {})
        choices = [c["id"] for c in opened.get("choices", [])]
        check(not opened["available"] and own["care"] in choices and other["care"] not in choices, "legacy authorized choices")
        denied = clients["nurse"].ok(f"/api/user/notifications/{nid}/open?recordId={other['care']}", "POST", {})
        check(not denied["available"], "legacy foreign record denied")
        selected = clients["nurse"].ok(f"/api/user/notifications/{nid}/open?recordId={own['care']}", "POST", {})
        check(selected["available"] and f"requestId={own['care']}" in selected["href"], "legacy chosen record")
        check(sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=nid)[0]["r"] == 1, "legacy read persisted")
        sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
          SELECT UserID,'New care request',@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@email""",
          message=text + " [[nabda:Care:2147483647]]", email=marker + "-nurse@example.test")
        deleted = sql("SELECT NotificationID id FROM dbo.Notification WHERE Message=@message", message=text + " [[nabda:Care:2147483647]]")[0]["id"]
        unavailable = clients["nurse"].ok(f"/api/user/notifications/{deleted}/open", "POST", {})
        check(not unavailable["available"] and not unavailable.get("choices"), "deleted reference must not be replaced")

    def cancelled_projection():
        roles = [("doctor", "DoctorWorkspace", "appointments"), ("nurse", "NurseWorkspace", "careRequests")]
        before = {role: action(role, name, dict(section="finance", financeMetric="earnings", language="en", period="all"))["data"][0]["lines"]
                  for role, name, _ in roles}
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DECLARE @patientId int=(SELECT UserID FROM dbo.[User] WHERE Email=@patient);
          INSERT dbo.Appointment(PatientUserID,DoctorID,StartsAt,EndsAt,ConsultationFee,DepositAmount,Status,CreatedAt)
          SELECT @patientId,d.DoctorID,DATEADD(day,-1,GETDATE()),DATEADD(minute,30,DATEADD(day,-1,GETDATE())),
            30,6,'Cancelled',SYSUTCDATETIME() FROM dbo.DoctorProfile d JOIN dbo.[User] u ON u.UserID=d.UserID WHERE u.Email=@doctor;
          DECLARE @appointment int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.Payment(UserID,AppointmentID,Amount,Status,PaidAt,CreatedAt)
          VALUES(@patientId,@appointment,6,'Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME());
          INSERT dbo.CareRequest(PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,ElderlyName,
            PreferredStartAt,DurationHours,QuotedTotal,Status,CreatedAt)
          SELECT @patientId,c.CareServiceID,c.PreferredNurseID,c.VisitAddressSnapshot,c.ElderlyName,
            DATEADD(day,-1,GETDATE()),c.DurationHours,30,'Cancelled',SYSUTCDATETIME()
          FROM dbo.CareRequest c WHERE c.CareRequestID=@care;
          DECLARE @careId int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.Payment(UserID,CareRequestID,Amount,Status,PaidAt,CreatedAt)
          VALUES(@patientId,@careId,6,'Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME());
          COMMIT;""", patient=marker + "-patient@example.test", doctor=marker + "-doctor@example.test", care=own["care"])
        for role, name, collection in roles:
            after = action(role, name, dict(section="finance", financeMetric="earnings", language="en", period="all"))["data"][0]["lines"]
            check(after == before[role], role + " cancelled service excluded from earned revenue")
            dashboard = clients[role].ok("/api/user/bootstrap")[collection]
            check(any(r.get("status") == "Cancelled" and r.get("totalPaid") == 6 and r.get("remainingBalance") == 0 for r in dashboard),
                  role + " cancellation closes balance without erasing payment")

    def invoice_notifications():
        # Synthetic ledger entries belong only to the disposable test patient.
        sql("""INSERT dbo.Payment(UserID,CareRequestID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
          SELECT PatientUserID,CareRequestID,6,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()
          FROM dbo.CareRequest WHERE CareRequestID=@care;
          INSERT dbo.Payment(UserID,PharmacyOrderID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
          SELECT PatientUserID,PharmacyOrderID,7,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()
          FROM dbo.PharmacyOrder WHERE PharmacyOrderID=@order;""", care=own["care"], order=own["order"])
        payments = {}
        for kind, column in (("appointment", "AppointmentID"), ("care", "CareRequestID"), ("order", "PharmacyOrderID")):
            payments[kind] = sql(f"SELECT TOP 1 PaymentID id FROM dbo.Payment WHERE {column}=@id AND Status='Succeeded' ORDER BY PaymentID DESC",
                                 id=own[kind])[0]["id"]
        targets = {"patient": ("appointment", "paymentId", payments["appointment"]),
                   "doctor": ("appointment", "appointmentId", own["appointment"]),
                   "nurse": ("care", "requestId", own["care"]),
                   "pharmacy": ("order", "orderId", "p-" + str(own["order"])),
                   "admin": ("appointment", "paymentId", payments["appointment"])}
        notes = {}
        for role, (kind, key, target) in targets.items():
            title = marker + " invoice " + role
            sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
              SELECT UserID,@title,@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@email""",
              title=title, message=f"Invoice [[nabda:Invoice:{payments[kind]}]]", email=marker + "-" + role + "@example.test")
            nid = sql("SELECT NotificationID id FROM dbo.Notification WHERE Title=@title", title=title)[0]["id"]
            notes[role] = dict(id=nid, key=key, target=target)
            reply = clients[role].ok(f"/api/user/notifications/{nid}/open", "POST", {})
            check(reply["available"] and f"{key}={target}" in reply["href"], role + " invoice target")
            check(clients[role].call(reply["href"])[0] == 200, role + " invoice destination")
            check(sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=nid)[0]["r"] == 1,
                  role + " invoice read persisted")
        if os.environ.get("AI_CYCLE_INVOICE_BROWSER"):
            env = dict(os.environ, AI_CYCLE_BROWSER_INVOICES=json.dumps(notes),
                       AI_CYCLE_BROWSER=json.dumps(dict(base=base, password=password, marker=marker,
                           users={role: marker + "-" + role + "@example.test" for role in targets})))
            process = subprocess.run(["node", str(fixture["ROOT"] / "tests/ai-doctor-cycle-browser.mjs")],
                env=env, text=True, capture_output=True, timeout=240)
            print(process.stdout)
            if process.returncode: raise AssertionError("Invoice browser checks failed: " + process.stderr[-800:])

    def unrecorded_commission():
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DECLARE @patient int=(SELECT UserID FROM dbo.[User] WHERE Email=@email);
          INSERT dbo.Appointment(PatientUserID,DoctorID,StartsAt,EndsAt,ConsultationFee,DepositAmount,Status,CreatedAt)
          SELECT @patient,d.DoctorID,DATEADD(day,-1,GETDATE()),DATEADD(minute,30,DATEADD(day,-1,GETDATE())),30,6,'Completed',SYSUTCDATETIME()
          FROM dbo.DoctorProfile d JOIN dbo.[User] u ON u.UserID=d.UserID WHERE u.Email=@doctor;
          DECLARE @appointment int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.Payment(UserID,AppointmentID,Amount,Status,PaidAt,CreatedAt)
          VALUES(@patient,@appointment,30,'Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME());
          INSERT dbo.CareRequest(PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,ElderlyName,
            PreferredStartAt,DurationHours,QuotedTotal,Status,CreatedAt)
          SELECT PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,ElderlyName,
            DATEADD(day,-1,GETDATE()),DurationHours,30,'Completed',SYSUTCDATETIME()
          FROM dbo.CareRequest WHERE CareRequestID=@care;
          DECLARE @request int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.Payment(UserID,CareRequestID,Amount,Status,PaidAt,CreatedAt)
          VALUES(@patient,@request,30,'Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME());
          COMMIT;""", email=marker + "-patient@example.test", doctor=marker + "-doctor@example.test", care=own["care"])
        for role, collection, fee, commission_field in (("doctor", "appointments", "consultationFee", "commissionAmount"),
                                                        ("nurse", "careRequests", "totalPrice", "careCommissionAmount")):
            dashboard = clients[role].ok("/api/user/bootstrap")[collection]
            eligible = [r for r in dashboard if r["status"] == "Completed" and r["date"].startswith(str(today)[:7])]
            expected = sum(float(r[fee]) - float(r[commission_field]) for r in eligible)
            reply = chat(role, "كم ربحت هاد الشهر؟")
            check(f"{expected:,.2f} د.أ" in reply["message"] and "حسب الملف" in reply["message"],
                  role + " missing ledger commission uses the profile rate, not zero")

    def browser():
        sql("""INSERT dbo.Appointment(PatientUserID,DoctorID,StartsAt,EndsAt,ConsultationFee,DepositAmount,Status,CreatedAt)
          SELECT u.UserID,d.DoctorID,CONVERT(datetime2,@at,126),DATEADD(minute,30,CONVERT(datetime2,@at,126)),30,6,'Pending',SYSUTCDATETIME()
          FROM dbo.[User] u CROSS JOIN dbo.DoctorProfile d JOIN dbo.[User] du ON du.UserID=d.UserID
          WHERE u.Email=@patient AND du.Email=@doctor;""", at=str(tomorrow) + "T12:00:00",
            patient=marker + "-patient@example.test", doctor=marker + "-doctor@example.test")
        # Give each professional a pending record for the selection UI.
        sql("""INSERT dbo.CareRequest(PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,ElderlyName,
              PreferredStartAt,DurationHours,QuotedTotal,Status,CreatedAt)
          SELECT PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,ElderlyName,
              DATEADD(day,1,PreferredStartAt),DurationHours,QuotedTotal,'Pending',SYSUTCDATETIME()
          FROM dbo.CareRequest WHERE CareRequestID=@care;
          INSERT dbo.PharmacyOrder(PatientUserID,PharmacyID,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt)
          SELECT PatientUserID,PharmacyID,DeliveryAddressSnapshot,TotalAmount,'Pending','Not Started',SYSUTCDATETIME()
          FROM dbo.PharmacyOrder WHERE PharmacyOrderID=@order;""", care=own["care"], order=own["order"])
        roles = {"patient": ("Appointment", own["appointment"], "appointmentId"), "doctor": ("Appointment", own["appointment"], "appointmentId"),
                 "nurse": ("Care", own["care"], "requestId"), "pharmacy": ("Pharmacy", own["order"], "orderId"),
                 "admin": ("Contact", own["feedback"], "messageId")}
        users = {}
        for role, (kind, target, key) in roles.items():
            users[role] = marker + "-" + role + "@example.test"
            users[role + "Target"] = f"{key}={('p-' if role == 'pharmacy' else '')}{target}"
            sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
              SELECT UserID,@title,@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@email""",
              title=marker + " browser " + role, message=f"Test [[nabda:{kind}:{target}]]", email=users[role])
        quota_missing = sql("SELECT CASE WHEN OBJECT_ID(N'dbo.AIUsageRequest',N'U') IS NULL THEN 1 ELSE 0 END missing")[0]["missing"]
        env = dict(os.environ, AI_REGRESSION_SELECTION_BROWSER="1", AI_CYCLE_PATIENT_QUOTA_BLOCKED=str(quota_missing),
                   AI_CYCLE_BROWSER=json.dumps(dict(base=base, users=users, password=password, marker=marker)))
        process = subprocess.run(["node", str(fixture["ROOT"] / "tests/ai-doctor-cycle-browser.mjs")],
            env=env, text=True, capture_output=True, timeout=240)
        print(process.stdout)
        if process.returncode: raise AssertionError("Browser checks failed: " + process.stderr[-800:])

    scenario("Jordan date ranges and exact counts", dates)
    scenario("Pending selection without prior results", selection_without_history)
    scenario("Ordinal acceptance/rejection with confirmation", contextual)
    scenario("Doctor/nurse schedules", schedule)
    scenario("Doctor/nurse/pharmacy/admin financial summaries", finances)
    scenario("Five-role notification ownership, links and read state", notifications)
    scenario("Legacy and deleted notification references", legacy_notifications)
    scenario("Cancelled services and dashboard balances", cancelled_projection)
    scenario("Invoice notification targets and read state", invoice_notifications)
    scenario("Missing ledger commission does not zero profile earnings", unrecorded_commission)
    if not os.environ.get("AI_CYCLE_SKIP_BROWSER"):
        scenario("Five-role browser notification navigation", browser)


if __name__ == "__main__":
    fixture["main"](run)
    for name, result in results:
        print(result, name)
    if any(result != "PASS" for _, result in results):
        raise SystemExit(1)
