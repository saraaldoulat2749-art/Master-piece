"""Nurse assistant checks using disposable records in CarePlusSystemDB_Test."""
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


def check(value, detail):
    if not value:
        raise AssertionError(detail)


def scenario(name, fn):
    try:
        fn()
        results.append((name, "PASS"))
    except Exception as error:
        results.append((name, "FAIL: " + str(error)))


def run(base, marker, password, clients, own, other):
    today = (datetime.now(timezone.utc) + timedelta(hours=3)).date()
    tomorrow = today + timedelta(days=1)
    nurse = marker + "-nurse@example.test"
    patient = marker + "-patient@example.test"
    services = sql("SELECT CareServiceID id,ServiceName name FROM dbo.CareService WHERE IsActive=1")
    home = next((s["id"] for s in services if s["name"] == "Home Nursing Visit"), None)
    hospital = next((s["id"] for s in services if s["name"] == "Companion Care Visit"), None)
    check(home and hospital, "existing home and hospital services required")
    clients["nurse"].ok("/api/nurses/me/services", "PUT", [home, hospital])
    sql("""INSERT dbo.NurseSchedule(NurseID,DayOfWeek,StartTime,EndTime)
      SELECT n.NurseID,1,'09:00','17:00' FROM dbo.NurseProfile n JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.Email=@nurse;
      INSERT dbo.CareRequest(PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,ElderlyName,
          PreferredStartAt,DurationHours,QuotedTotal,Status,CreatedAt)
      SELECT u.UserID,v.service,n.NurseID,v.address,'Test recipient',CONVERT(datetime2,v.at,126),1,30,v.status,SYSUTCDATETIME()
      FROM dbo.[User] u CROSS JOIN dbo.NurseProfile n JOIN dbo.[User] nu ON nu.UserID=n.UserID
      CROSS JOIN (VALUES (@home,@homeAddress,@first,'Pending'),(@hospital,'Test hospital',@second,'Pending'),
          (@home,'Test completed address',@completed,'Completed')) v(service,address,at,status)
      WHERE u.Email=@patient AND nu.Email=@nurse;""",
        nurse=nurse, patient=patient, home=home, hospital=hospital,
        homeAddress="Test address geo:31.95,35.91", first=str(tomorrow)+"T09:00:00",
        second=str(tomorrow)+"T10:00:00", completed=str(today)+"T12:00:00")
    completed = sql("""SELECT TOP 1 c.CareRequestID id FROM dbo.CareRequest c JOIN dbo.[User] u ON u.UserID=c.PatientUserID
      WHERE u.Email=@patient AND c.Status='Completed'""", patient=patient)[0]["id"]
    # The second payment is for a future visit and was collected today.
    sql("""INSERT dbo.Payment(UserID,CareRequestID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
      SELECT u.UserID,c.CareRequestID,6,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()
      FROM dbo.[User] u JOIN dbo.CareRequest c ON c.PatientUserID=u.UserID
      WHERE u.Email=@patient AND (c.CareRequestID=@completed OR c.VisitAddressSnapshot=@address);
      INSERT dbo.Commission(PaymentID,RateApplied,CommissionAmount,CreatedAt)
      SELECT p.PaymentID,20,1.2,SYSUTCDATETIME() FROM dbo.Payment p JOIN dbo.[User] u ON u.UserID=p.UserID
      WHERE u.Email=@patient AND p.CareRequestID IN
        (SELECT CareRequestID FROM dbo.CareRequest WHERE CareRequestID=@completed OR VisitAddressSnapshot=@address);""",
        patient=patient, completed=completed, address="Test address geo:31.95,35.91")
    keys = {role: str(uuid.uuid4()) for role in ("nurse", "nurse2")}

    def chat(text, role="nurse", language="ar"):
        return clients[role].ok("/api/ai/widget-chat", "POST", dict(message=text, language=language,
            requestId=str(uuid.uuid4()), conversationKey=keys[role], consent=True))

    def action(role, name, params):
        return clients[role].call("/api/ai/action", "POST", dict(action=name, parameters=params, requestId=str(uuid.uuid4())))

    def rows(reply):
        check(reply.get("action", {}).get("type") == "WorkspaceRecords", "expected records: " + str(reply.get("message")))
        return reply["action"]["records"]

    def ids(reply):
        return [int(re.match(r"#(\d+)", row["title"])[1]) for row in rows(reply)]

    def location():
        listed = ids(chat("فرجيني الطلبات المعلقة"))
        check(len(listed) >= 2, "pending list")
        result = chat("وين موقع المريض لأول زيارة؟")
        check(result.get("action", {}).get("type") == "NurseVisitLocation", "location action")
        visit = result["action"]["visit"]
        expected = sql("SELECT VisitAddressSnapshot address FROM dbo.CareRequest WHERE CareRequestID=@id", id=listed[0])[0]
        check(visit["id"] == listed[0] and visit["address"] == expected["address"], "correct visit address")
        check("31.95%2C35.91" in visit["mapUrl"], "explicit coordinates on map")
        check(action("nurse2", "NurseWorkspace", dict(section="location", id=listed[0], language="ar"))[0] == 400,
              "foreign visit denied")
        check(action("patient", "NurseWorkspace", dict(section="location", id=listed[0], language="ar"))[0] != 200,
              "patient denied nurse location")

    def transitions():
        listed = ids(chat("اعرض الطلبات المعلقة"))
        variant = chat("وافق عالطلب الأول")
        check(variant.get("action", {}).get("type") == "ConfirmationRequired", "Jordanian approval variant")
        chat("إلغاء")
        first = chat("اقبل أول طلب")
        check(first.get("action", {}).get("type") == "ConfirmationRequired", "accept needs confirmation")
        check(sql("SELECT Status s FROM dbo.CareRequest WHERE CareRequestID=@id", id=listed[0])[0]["s"] == "Pending", "no early write")
        chat("أكد")
        check(sql("SELECT Status s FROM dbo.CareRequest WHERE CareRequestID=@id", id=listed[0])[0]["s"] == "Accepted", "accepted")
        dashboard = clients["nurse"].ok("/api/user/bootstrap")["careRequests"]
        check(any(str(r["id"]) == str(listed[0]) and r["status"] == "Accepted" for r in dashboard), "dashboard acceptance")
        listed = ids(chat("اعرض الطلبات المعلقة"))
        check(len(listed) >= 2, "second pending request")
        check("سبب" in chat("ارفض الطلب الثاني")["message"], "reason required")
        check(chat("السبب عدم التوفر").get("action", {}).get("type") == "ConfirmationRequired", "reject needs confirmation")
        check(sql("SELECT Status s FROM dbo.CareRequest WHERE CareRequestID=@id", id=listed[1])[0]["s"] == "Pending", "no early rejection")
        chat("أكد")
        check(sql("SELECT Status s FROM dbo.CareRequest WHERE CareRequestID=@id", id=listed[1])[0]["s"] == "Rejected", "rejected")
        dashboard = clients["nurse"].ok("/api/user/bootstrap")["careRequests"]
        check(any(str(r["id"]) == str(listed[1]) and r["status"] == "Rejected" for r in dashboard), "dashboard rejection")

    def service_prices():
        rate = sql("SELECT HourlyRate rate FROM dbo.NurseProfile n JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.Email=@nurse", nurse=nurse)[0]["rate"]
        for phrase in ("شو الخدمات اللي بقدمها؟", "كم سعر كل خدمة؟", "شو أغلى خدمة عندي؟"):
            data = rows(chat(phrase))
            check(len(data) == 2 and all(any(f"{float(rate):.2f}" in line for line in r["lines"]) for r in data), phrase)
            check(all(any("بالساعة" in line for line in r["lines"]) and any("نوع الموقع" in line for line in r["lines"]) for r in data),
                  "pricing and location types")

    def dates_and_finance():
        home_ids = ids(chat("اعرض زياراتي المنزلية بكرا"))
        hospital_ids = ids(chat("اعرض زياراتي في المستشفى بكرا"))
        check(home_ids and hospital_ids and not set(home_ids).intersection(hospital_ids), "home/hospital filters")
        today_ids = ids(chat("شو زياراتي اليوم؟"))
        expected_today = sql("""SELECT c.CareRequestID id FROM dbo.CareRequest c
          JOIN dbo.NurseProfile n ON n.NurseID=c.PreferredNurseID JOIN dbo.[User] u ON u.UserID=n.UserID
          WHERE u.Email=@nurse AND CAST(c.PreferredStartAt AS date)=CONVERT(date,@day,126)""", nurse=nurse, day=str(today))
        check(set(today_ids) == {r["id"] for r in expected_today}, "Jordan today filter")
        upcoming_ids = ids(chat("فرجيني زياراتي الجاية"))
        expected_upcoming = sql("""SELECT c.CareRequestID id FROM dbo.CareRequest c
          JOIN dbo.NurseProfile n ON n.NurseID=c.PreferredNurseID JOIN dbo.[User] u ON u.UserID=n.UserID
          WHERE u.Email=@nurse AND c.PreferredStartAt>=DATEADD(hour,3,SYSUTCDATETIME())
            AND c.Status NOT IN ('Cancelled','Rejected','Completed','Expired')""", nurse=nurse)
        check(set(upcoming_ids) == {r["id"] for r in expected_upcoming}, "upcoming filter")
        clinic = chat("اعرض مواعيدي في العيادة بكرا")
        check(not clinic.get("action", {}).get("records"), "no unsupported clinic records")
        check(rows(chat("شو ساعات دوامي؟"))[0]["lines"][0] == "09:00 – 17:00", "schedule")
        for phrase in ("كم أرباحي هاد الأسبوع؟", "كم ربحت هاد الشهر؟"):
            reply = chat(phrase)
            check(not reply.get("action") and "صافي الخدمات المكتملة حسب الملف" in reply["message"],
                  "direct Arabic earnings: " + str(reply))
        reply = chat("كم عمولة الموقع؟")
        check(not reply.get("action") and "النسبة الحالية" in reply["message"] and "عمولة الخدمات المكتملة حسب الملف" in reply["message"],
              "direct Arabic commission")
        # Explicit local-day range checks the payment-date ledger independently of visit dates.
        day_start = datetime.combine(today, datetime.min.time(), timezone(timedelta(hours=3))).astimezone(timezone.utc).replace(tzinfo=None).isoformat()
        day_end = datetime.combine(today + timedelta(days=1), datetime.min.time(), timezone(timedelta(hours=3))).astimezone(timezone.utc).replace(tzinfo=None).isoformat()
        ledger = sql("""SELECT COALESCE(SUM(p.Amount),0) amount,COALESCE(SUM(cm.CommissionAmount),0) commission
          FROM dbo.Payment p JOIN dbo.CareRequest c ON c.CareRequestID=p.CareRequestID
          JOIN dbo.NurseProfile n ON n.NurseID=c.PreferredNurseID JOIN dbo.[User] u ON u.UserID=n.UserID
          LEFT JOIN dbo.Commission cm ON cm.PaymentID=p.PaymentID
          WHERE u.Email=@nurse AND p.Status='Succeeded' AND p.PaidAt>=CONVERT(datetime2,@start,126) AND p.PaidAt<CONVERT(datetime2,@end,126)""",
          nurse=nurse, start=day_start, end=day_end)[0]
        status, response = action("nurse", "NurseWorkspace", dict(section="finance", language="en", period="range", **{"from":str(today),"to":str(today)}))
        check(status == 200, "finance read")
        lines = response["data"][0]["lines"]
        check(f"Collected payments: {float(ledger['amount']):.2f} JOD" in lines and
              f"Recorded commission: {float(ledger['commission']):.2f} JOD" in lines, "payment ledger matches SQL")
        dash = clients["nurse"].ok("/api/user/bootstrap")["careRequests"]
        row = next(r for r in dash if str(r["id"]) == str(completed))
        status, response = action("nurse", "NurseWorkspace", dict(section="finance", language="en", period="range", **{"from":str(today),"to":str(today)}))
        lines = response["data"][0]["lines"]
        check(f"Estimated commission on completed services: {float(row['careCommissionAmount']):.2f} JOD" in lines and
              f"Estimated provider net: {float(row['totalPrice'])-float(row['careCommissionAmount']):.2f} JOD" in lines, "dashboard finance")

    def notifications():
        title = marker + " nurse notification"
        sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
          SELECT UserID,@title,@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@nurse""",
          title=title, message=f"Visit [[nabda:Care:{completed}]]", nurse=nurse)
        nid = sql("SELECT NotificationID id FROM dbo.Notification WHERE Title=@title", title=title)[0]["id"]
        reply = chat("فرجيني إشعاراتي")
        check(reply.get("action", {}).get("type") == "Notifications" and
              any(n["id"] == nid and not n["isRead"] for n in reply["action"]["records"]), "real unread notification")
        denied = clients["nurse2"].ok(f"/api/user/notifications/{nid}/open", "POST", {})
        check(not denied["available"] and sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=nid)[0]["r"] == 0, "foreign notification denied")
        opened = clients["nurse"].ok(f"/api/user/notifications/{nid}/open", "POST", {})
        check(opened["available"] and f"requestId={completed}" in opened["href"], "specific record navigation")
        check(sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=nid)[0]["r"] == 1, "read persisted")
        payment = sql("""SELECT TOP 1 p.PaymentID id FROM dbo.Payment p
          JOIN dbo.CareRequest c ON c.CareRequestID=p.CareRequestID
          WHERE c.CareRequestID=@id AND p.Status='Succeeded'""", id=completed)[0]["id"]
        sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
          SELECT UserID,@title,@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@nurse""",
          title=title + " payment", message=f"Payment [[nabda:Invoice:{payment}]]", nurse=nurse)
        payment_note = sql("SELECT NotificationID id FROM dbo.Notification WHERE Title=@title", title=title + " payment")[0]["id"]
        opened = clients["nurse"].ok(f"/api/user/notifications/{payment_note}/open", "POST", {})
        check(opened["available"] and f"requestId={completed}" in opened["href"], "payment opens owned care request")

    def browser():
        title = marker + " browser nurse"
        sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
          SELECT UserID,@title,@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@nurse""",
          title=title, message=f"Visit [[nabda:Care:{completed}]]", nurse=nurse)
        env = dict(os.environ, AI_CYCLE_BROWSER=json.dumps(dict(base=base, users={"nurse":nurse, "nurseTarget":f"requestId={completed}"},
            password=password, marker=marker)), AI_CYCLE_BROWSER_ROLES="nurse", AI_NURSE_BROWSER="1")
        process = subprocess.run(["node", str(fixture["ROOT"] / "tests/ai-doctor-cycle-browser.mjs")],
            env=env, text=True, capture_output=True, timeout=180)
        print(process.stdout)
        check(process.returncode == 0, "browser: " + process.stderr[-800:])

    try:
        scenario("Contextual visit location and ownership", location)
        scenario("Confirmed acceptance/rejection and dashboard", transitions)
        scenario("Service prices and location types", service_prices)
        scenario("Schedule, location filters and financial ledger", dates_and_finance)
        scenario("Notifications and read ownership", notifications)
        scenario("Browser nurse cycle", browser)
    finally:
        # These schedules belong only to the disposable fixture user.
        sql("""DELETE s FROM dbo.NurseSchedule s JOIN dbo.NurseProfile n ON n.NurseID=s.NurseID
          JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.Email=@nurse""", nurse=nurse)


if __name__ == "__main__":
    fixture["main"](run)
    for name, result in results:
        print(result, name)
    if any(result != "PASS" for _, result in results):
        raise SystemExit(1)
