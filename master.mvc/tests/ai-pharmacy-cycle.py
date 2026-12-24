"""Exercise the pharmacy assistant against disposable CarePlusSystemDB_Test records."""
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
    pharmacy = marker + "-pharmacy@example.test"
    pharmacy2 = marker + "-pharmacy2@example.test"
    patient = marker + "-patient@example.test"
    patient2 = marker + "-patient2@example.test"
    panadol, low, empty, foreign = [marker + s for s in (" Panadol", " Amoxicillin", " Empty", " Foreign")]
    keys = {role: str(uuid.uuid4()) for role in ("pharmacy", "pharmacy2")}

    def chat(text, role="pharmacy", language="ar"):
        return clients[role].ok("/api/ai/widget-chat", "POST", dict(message=text, language=language,
            requestId=str(uuid.uuid4()), conversationKey=keys[role], consent=True))

    def action(role, name, params, **extra):
        return clients[role].call("/api/ai/action", "POST", dict(action=name, parameters=params,
            requestId=str(uuid.uuid4()), **extra))

    def rows(reply):
        check((reply.get("action") or {}).get("type") == "WorkspaceRecords", "expected records: " + str(reply))
        return reply["action"]["records"]

    def ids(reply):
        return [int(re.match(r"#(\d+)", r["title"])[1]) for r in rows(reply)]

    def status(order):
        return sql("SELECT Status s FROM dbo.PharmacyOrder WHERE PharmacyOrderID=@id", id=order)[0]["s"]

    # All fixture names and both users are unique to this run. No catalog rows are shared.
    sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
      UPDATE dbo.PharmacyOrder SET Status='Cancelled',DeliveryStatus='Cancelled'
        WHERE PharmacyOrderID=@fixtureOrder;
      INSERT dbo.Medicine(MedicineName,IsActive) VALUES (@panadol,1),(@low,1),(@empty,1),(@foreign,1);
      INSERT dbo.PharmacyMedicine(PharmacyID,MedicineID,UnitPrice,IsListed)
      SELECT p.PharmacyID,m.MedicineID,3,1 FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID
      CROSS JOIN dbo.Medicine m WHERE (u.Email=@pharmacy AND m.MedicineName IN (@panadol,@low,@empty))
         OR (u.Email=@pharmacy2 AND m.MedicineName=@foreign);
      INSERT dbo.InventoryBatch(PharmacyMedicineID,BatchNumber,ExpiresAt,QuantityAvailable)
      SELECT pm.PharmacyMedicineID,@marker,DATEADD(day,30,CAST(SYSUTCDATETIME() AS date)),
        CASE m.MedicineName WHEN @panadol THEN 7 WHEN @low THEN 3 WHEN @empty THEN 0 ELSE 99 END
      FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID
      WHERE m.MedicineName IN (@panadol,@low,@empty,@foreign);
      INSERT dbo.InventoryBatch(PharmacyMedicineID,BatchNumber,ExpiresAt,QuantityAvailable)
      SELECT pm.PharmacyMedicineID,@marker,DATEADD(day,-1,CAST(SYSUTCDATETIME() AS date)),50
      FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID WHERE m.MedicineName=@panadol;
      INSERT dbo.PharmacyOrder(PatientUserID,PharmacyID,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt,
          DeliveryLatitude,DeliveryLongitude,DeliveryDistanceKm,DeliveryCategory,DeliveryFee)
      SELECT u.UserID,p.PharmacyID,@marker+' address',v.total,v.status,'Not Started',SYSUTCDATETIME(),
        CASE WHEN v.status='Completed' THEN SYSUTCDATETIME() ELSE NULL END,32.55,35.85,2,'Nearby',2
      FROM dbo.[User] u CROSS JOIN dbo.Pharmacy p JOIN dbo.[User] pu ON pu.UserID=p.UserID
      CROSS JOIN (VALUES ('Pending',12),('Pending',12),('Pending',12),('Completed',22),
        ('Rejected',21),('Cancelled',27)) v(status,total) WHERE u.Email=@patient AND pu.Email=@pharmacy;
      INSERT dbo.PharmacyOrder(PatientUserID,PharmacyID,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
      SELECT u.UserID,p.PharmacyID,@marker+' other',297,'Completed','Delivered',SYSUTCDATETIME(),SYSUTCDATETIME()
      FROM dbo.[User] u CROSS JOIN dbo.Pharmacy p JOIN dbo.[User] pu ON pu.UserID=p.UserID
      WHERE u.Email=@patient2 AND pu.Email=@pharmacy2;
      COMMIT;""", marker=marker, panadol=panadol, low=low, empty=empty, foreign=foreign,
        pharmacy=pharmacy, pharmacy2=pharmacy2, patient=patient, patient2=patient2, fixtureOrder=own["order"])
    orders = sql("""SELECT o.PharmacyOrderID id,o.Status s,o.TotalAmount total FROM dbo.PharmacyOrder o
      JOIN dbo.Pharmacy p ON p.PharmacyID=o.PharmacyID JOIN dbo.[User] u ON u.UserID=p.UserID
      WHERE u.Email=@pharmacy AND o.DeliveryAddressSnapshot=@address ORDER BY o.PharmacyOrderID DESC""",
        pharmacy=pharmacy, address=marker + " address")
    pending = [r["id"] for r in orders if r["s"] == "Pending"]
    completed = next(r["id"] for r in orders if r["s"] == "Completed" and r["total"] == 22)
    rejected = next(r["id"] for r in orders if r["s"] == "Rejected")
    cancelled = next(r["id"] for r in orders if r["s"] == "Cancelled")
    check(len(pending) == 3, "three pending fixtures")
    try:
        sql("""INSERT dbo.PharmacyOrderItem(PharmacyOrderID,PharmacyMedicineID,BatchID,Quantity,UnitPriceAtOrder)
          SELECT o.id,pm.PharmacyMedicineID,b.BatchID,o.qty,o.price FROM
          (VALUES (@a,1,3),(@b,1,3),(@c,1,3),(@done,4,3),(@refund,7,3),(@cancel,9,3)) o(id,qty,price)
          JOIN dbo.PharmacyMedicine pm ON pm.MedicineID=(SELECT MedicineID FROM dbo.Medicine WHERE MedicineName=@panadol)
          JOIN dbo.InventoryBatch b ON b.PharmacyMedicineID=pm.PharmacyMedicineID AND b.ExpiresAt>CAST(SYSUTCDATETIME() AS date);
          INSERT dbo.PharmacyOrderItem(PharmacyOrderID,PharmacyMedicineID,Quantity,UnitPriceAtOrder)
          SELECT @done,pm.PharmacyMedicineID,2,4 FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID
          WHERE m.MedicineName=@low;
          INSERT dbo.PharmacyOrderItem(PharmacyOrderID,PharmacyMedicineID,Quantity,UnitPriceAtOrder)
          SELECT o.PharmacyOrderID,pm.PharmacyMedicineID,99,3 FROM dbo.PharmacyOrder o
          JOIN dbo.Pharmacy p ON p.PharmacyID=o.PharmacyID JOIN dbo.[User] u ON u.UserID=p.UserID
          JOIN dbo.PharmacyMedicine pm ON pm.PharmacyID=p.PharmacyID JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID
          WHERE u.Email=@pharmacy2 AND m.MedicineName=@foreign;
          INSERT dbo.Payment(UserID,PharmacyOrderID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
          SELECT u.UserID,v.id,v.amount,'Test',v.status,CASE WHEN v.status='Pending' THEN NULL ELSE SYSUTCDATETIME() END,SYSUTCDATETIME()
          FROM dbo.[User] u CROSS JOIN (VALUES (@done,2.4,'Succeeded'),(@a,1.2,'Pending')) v(id,amount,status)
          WHERE u.Email=@patient;
          INSERT dbo.Commission(PaymentID,RateApplied,CommissionAmount,CreatedAt)
          SELECT p.PaymentID,20,0.48,SYSUTCDATETIME() FROM dbo.Payment p WHERE p.PharmacyOrderID=@done AND p.Status='Succeeded';""",
            a=pending[0], b=pending[1], c=pending[2], done=completed, refund=rejected, cancel=cancelled,
            panadol=panadol, low=low, foreign=foreign, pharmacy2=pharmacy2, patient=patient)

        def inventory():
            for text in ("كم حبة بنادول عندي؟", "كم Panadol عندي؟"):
                reply = chat(text)
                check(not reply.get("action") and "Panadol" in reply["message"] and
                      "الكمية المتوفرة في المخزون 7 وحدة" in reply["message"],
                      "named inventory " + text + ": " + str(reply))
            price = rows(chat("بكم بنادول؟"))
            check(len(price) == 1 and "Panadol" in price[0]["title"] and "الكمية: 57" in price[0]["lines"] and
                  "الكمية غير المنتهية: 7" in price[0]["lines"], "named inventory price")
            english = chat("How many tablets of Panadol do I have in stock?", language="en")
            check(not english.get("action") and "Panadol" in english["message"] and
                  "7 units in stock" in english["message"], "English inventory: " + str(english))
            out = rows(chat("شو الأدوية اللي خلصت؟"))
            check(len(out) == 1 and empty in out[0]["title"] and "الكمية: 0" in out[0]["lines"], "out of stock")
            low_rows = rows(chat("شو الأدوية اللي قربت تخلص؟"))
            check(len(low_rows) == 1 and low in low_rows[0]["title"] and "الكمية: 3" in low_rows[0]["lines"], "low stock")
            medical = chat("كم حبة بنادول آخذ؟")
            check(not (medical.get("action") or {}).get("records"), "dosage must not be inventory")
            medical = chat("شو الآثار الجانبية لدواء بنادول؟")
            check(not (medical.get("action") or {}).get("records"), "medical information must not be inventory")
            check(action("pharmacy2", "PharmacyWorkspace", dict(section="delivery", id=completed))[0] == 400,
                  "foreign delivery denied")

        def transitions():
            listed = ids(chat("فرجيني الطلبات الجديدة"))
            check(listed == pending, "only new orders in display order: " + str(listed))
            check(chat("اقبل أول طلب").get("action", {}).get("type") == "ConfirmationRequired", "accept confirmation")
            check(status(listed[0]) == "Pending", "no early acceptance")
            check("بنجاح" in chat("أكد")["message"], "accepted")
            check(status(listed[0]) == "Accepted", "accept persisted")
            check("سبب" in chat("ارفض الطلب الثاني")["message"], "rejection reason requested")
            check(chat("السبب عدم التوفر").get("action", {}).get("type") == "ConfirmationRequired", "reject confirmation")
            check(status(listed[1]) == "Pending", "no early rejection")
            chat("أكد")
            check(status(listed[1]) == "Rejected", "rejection persisted")
            dashboard = clients["pharmacy"].ok("/api/user/bootstrap")["orders"]
            check(any(r["id"] == "p-" + str(listed[0]) and r["status"] == "Accepted" for r in dashboard) and
                  any(r["id"] == "p-" + str(listed[1]) and r["status"] == "Rejected" for r in dashboard), "dashboard status")
            check(action("pharmacy2", "PharmacyChangeOrder", dict(id=listed[0], status="Preparing"))[0] == 400, "foreign action")
            params = dict(id=listed[0], status="Preparing", reason="")
            code, prepared = action("pharmacy", "PharmacyChangeOrder", params)
            check(code == 200 and prepared["requiresConfirmation"], "prepare order")
            code, result = action("pharmacy", "PharmacyChangeOrder", params, confirmed=True,
                                  confirmationToken=prepared["confirmationToken"])
            check(code == 200 and result["success"] and status(listed[0]) == "Preparing", "preparing persisted")
            check(ids(chat("اختار الطلب الأول")) == [listed[0]], "select prior first order")
            ready = chat("غير حالة الطلب لجاهز")
            check(ready.get("action", {}).get("type") == "ConfirmationRequired", "ready confirmation: " + str(ready))
            check(status(listed[0]) == "Preparing", "no early ready")
            chat("أكد")
            check(status(listed[0]) == "Out for Delivery", "ready persisted")
            check(action("pharmacy", "PharmacyChangeOrder", dict(id=listed[0], status="Accepted"))[0] == 400,
                  "invalid transition denied")

        def delivery():
            listed = ids(chat("فرجيني الطلبات الجديدة"))
            check(listed, "remaining pending order")
            reply = chat("وين موقع توصيل الطلب الأول؟")
            check(reply.get("action", {}).get("type") == "PharmacyDelivery", "delivery card: " + str(reply))
            d = reply["action"]["delivery"]
            check(d["id"] == listed[0] and d["address"] == marker + " address" and
                  d["mapUrl"].startswith("https://www.google.com/maps/search/"), "address and map")
            denied = chat(f"وين موقع توصيل الطلب {other['order']}؟")
            check(not denied.get("action"), "foreign address not exposed")
            selected = chat("اختار الأول")
            check(ids(selected) == [listed[0]], "select displayed order")
            sql("UPDATE dbo.PharmacyOrder SET DeliveryLatitude=NULL,DeliveryLongitude=NULL WHERE PharmacyOrderID=@id", id=listed[0])
            no_map = chat("وين موقع توصيل الطلب؟")
            check(no_map["action"]["delivery"]["mapUrl"] is None, "no invented map")
            sql("UPDATE dbo.PharmacyOrder SET DeliveryLatitude=32.55,DeliveryLongitude=35.85 WHERE PharmacyOrderID=@id", id=listed[0])

        def sales_and_finance():
            for text in ("شو أكثر دواء انباع؟", "شو أكثر دواء عليه طلب؟"):
                data = rows(chat(text))
                check(len(data) == 1 and "Panadol" in data[0]["title"] and "المباع: 4" in data[0]["lines"],
                      "sales " + text + ": " + str(data))
            units = chat("كم دواء بعت هاد الشهر؟")
            check(not units.get("action") and "6" in units["message"] and "وحد" in units["message"],
                  "direct monthly units: " + str(units))
            for text in ("كم أرباحي اليوم؟", "كم ربحت هاد الشهر؟"):
                reply = chat(text)
                check(not reply.get("action") and "صافي إيرادات الصيدلية قبل التكاليف حسب الملف: 22.00 د.أ" in reply["message"]
                      and "صافي الربح الفعلي" in reply["message"], "direct pharmacy earnings: " + str(reply))
            commission = chat("كم عمولة الموقع؟")
            dashboard = clients["pharmacy"].ok("/api/user/bootstrap")["orders"]
            order = next(r for r in dashboard if r["id"] == "p-" + str(completed))
            check(not commission.get("action") and "النسبة الحالية" in commission["message"] and
                  f"عمولة الخدمات المكتملة حسب الملف: {float(order['customerCommissionAmount']):.2f} د.أ" in commission["message"],
                  "direct pharmacy commission: " + str(commission))
            check(float(order["total"]) == 22 and float(order["customerCommissionAmount"]) ==
                  round(22 * float(order["commissionRate"]) / 100, 2), "dashboard commission matches rate")
            summary = action("pharmacy", "PharmacyWorkspace", dict(section="finance", language="ar", period="month"))[1]
            lines = summary["data"][0]["lines"]
            check(f"عمولة المنصة المقدرة على العميل: {float(order['customerCommissionAmount']):.2f} د.أ" in lines and
                  "صافي إيرادات الصيدلية قبل التكاليف: 22.00 د.أ" in lines, "dashboard gross and commission")
            check(next(r for r in dashboard if r["id"] == "p-" + str(rejected))["status"] == "Rejected",
                  "dashboard marks rejected order")
            code, data = action("pharmacy", "PharmacyWorkspace", dict(section="sales", period="range",
                **{"from": "2000-01-01", "to": "2000-01-02"}, language="en"))
            check(code == 200 and "Units sold: 0" in data["data"][0]["lines"], "sales date filter")

        def notifications():
            title = marker + " browser pharmacy"
            sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
              SELECT UserID,@title,@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@pharmacy""",
                title=title, message=f"Order [[nabda:Pharmacy:{completed}]]", pharmacy=pharmacy)
            nid = sql("SELECT NotificationID id FROM dbo.Notification WHERE Title=@title", title=title)[0]["id"]
            reply = chat("فرجيني إشعاراتي")
            check(reply.get("action", {}).get("type") == "Notifications" and
                  any(r["id"] == nid and not r["isRead"] for r in reply["action"]["records"]), "unread notification")
            denied = clients["pharmacy2"].ok(f"/api/user/notifications/{nid}/open", "POST", {})
            check(not denied["available"] and not sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=nid)[0]["r"],
                  "foreign notification denied")
            opened = clients["pharmacy"].ok(f"/api/user/notifications/{nid}/open", "POST", {})
            check(opened["available"] and f"orderId=p-{completed}" in opened["href"] and
                  sql("SELECT IsRead r FROM dbo.Notification WHERE NotificationID=@id", id=nid)[0]["r"], "read and navigate")
            payment = sql("SELECT PaymentID id FROM dbo.Payment WHERE PharmacyOrderID=@id AND Status='Succeeded'", id=completed)[0]["id"]
            sql("""INSERT dbo.Notification(UserID,Title,Message,IsRead,CreatedAt)
              SELECT UserID,@title,@message,0,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@pharmacy""",
                title=title + " payment", message=f"Payment [[nabda:Invoice:{payment}]]", pharmacy=pharmacy)
            pid = sql("SELECT NotificationID id FROM dbo.Notification WHERE Title=@title", title=title + " payment")[0]["id"]
            opened = clients["pharmacy"].ok(f"/api/user/notifications/{pid}/open", "POST", {})
            check(opened["available"] and f"orderId=p-{completed}" in opened["href"], "payment opens owned order")

        def browser():
            env = dict(os.environ, AI_CYCLE_BROWSER=json.dumps(dict(base=base, users={
                "pharmacy": pharmacy, "pharmacyTarget": f"orderId=p-{completed}"}, password=password, marker=marker)),
                AI_CYCLE_BROWSER_ROLES="pharmacy", AI_PHARMACY_BROWSER="1")
            process = subprocess.run(["node", str(fixture["ROOT"] / "tests/ai-doctor-cycle-browser.mjs")],
                env=env, text=True, capture_output=True, timeout=180)
            print(process.stdout)
            check(process.returncode == 0, "browser: " + process.stderr[-800:])
            check(status(pending[2]) == "Accepted", "browser confirmation persisted")
            dashboard = clients["pharmacy"].ok("/api/user/bootstrap")["orders"]
            check(any(r["id"] == "p-" + str(pending[2]) and r["status"] == "Accepted" for r in dashboard),
                  "browser update visible on dashboard")

        scenario("Inventory and medical distinction", inventory)
        scenario("Contextual transitions, confirmation and dashboard", transitions)
        scenario("Authorized delivery address and map", delivery)
        scenario("Sales, payment ledger and dashboard commission", sales_and_finance)
        scenario("Notifications and ownership", notifications)
        scenario("Browser pharmacy cycle", browser)
    finally:
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DELETE i FROM dbo.PharmacyOrderItem i JOIN dbo.PharmacyOrder o ON o.PharmacyOrderID=i.PharmacyOrderID
            JOIN dbo.[User] u ON u.UserID=o.PatientUserID WHERE u.Email IN (@patient,@patient2);
          DELETE b FROM dbo.InventoryBatch b JOIN dbo.PharmacyMedicine pm ON pm.PharmacyMedicineID=b.PharmacyMedicineID
            JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID WHERE m.MedicineName IN (@panadol,@low,@empty,@foreign);
          DELETE pm FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID
            WHERE m.MedicineName IN (@panadol,@low,@empty,@foreign);
          DELETE FROM dbo.Medicine WHERE MedicineName IN (@panadol,@low,@empty,@foreign);
          COMMIT;""", patient=patient, patient2=patient2, panadol=panadol, low=low, empty=empty, foreign=foreign)


if __name__ == "__main__":
    fixture["main"](run)
    for name, result in results:
        print(result, name)
    if any(result != "PASS" for _, result in results):
        raise SystemExit(1)
