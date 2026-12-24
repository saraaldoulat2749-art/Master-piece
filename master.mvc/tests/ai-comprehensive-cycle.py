"""SQL/HTTP checks for structured assistant queries. Only disposable test DB rows."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re
import runpy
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
    keys = {role: str(uuid.uuid4()) for role in clients}
    patient = marker + "-patient@example.test"
    patient2 = marker + "-patient2@example.test"
    product = marker + " product"
    now = datetime.now(timezone(timedelta(hours=3)))
    today = now.date()
    month = today.replace(day=1)
    next_month = (month.replace(day=28) + timedelta(days=4)).replace(day=1)
    previous = (month - timedelta(days=1)).replace(day=1)
    utc = lambda d: (datetime.combine(d, datetime.min.time()) - timedelta(hours=3)).isoformat()

    def chat(role, message, lang="ar"):
        return clients[role].ok("/api/ai/widget-chat", "POST", dict(message=message, language=lang,
            requestId=str(uuid.uuid4()), conversationKey=keys[role], consent=True))

    def rows(message, lang="ar"):
        response = chat("admin", message, lang)
        action = response.get("action") or {}
        check(action.get("type") == "WorkspaceRecords", message + ": " + str(response))
        return action["records"]

    def number(row, label):
        for line in row["lines"]:
            if line.startswith(label + ": "):
                return int(line.split(": ", 1)[1])
        raise AssertionError("Missing " + label + ": " + str(row))

    def scalar(query, **args):
        return sql(query, **args)[0]["n"]

    try:
        # Isolated users, products, and applications are created by the shared fixture.
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          UPDATE dbo.Product SET StockQuantity=0 WHERE ProductName=@product;
          INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,CreatedAt)
          SELECT u.UserID,r.RoleID,'Pending Verification',SYSUTCDATETIME()
          FROM dbo.[User] u CROSS JOIN dbo.[Role] r WHERE u.Email=@patient2 AND r.RoleName='Doctor';
          INSERT dbo.Cart(UserId,UpdatedAt) SELECT UserID,SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@patient;
          DECLARE @cart int=CONVERT(int,SCOPE_IDENTITY()), @productId int=(SELECT ProductId FROM dbo.Product WHERE ProductName=@product);
          INSERT dbo.CartItem(CartId,ProductId,Quantity) VALUES(@cart,@productId,3);
          DECLARE @item int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
          SELECT UserID,'Test address',15,'Completed','Delivered',SYSUTCDATETIME(),SYSUTCDATETIME()
          FROM dbo.[User] WHERE Email=@patient;
          DECLARE @delivered int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt)
          SELECT UserID,'Test address',500,'Cancelled','Cancelled',SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@patient;
          DECLARE @cancelled int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.StoreOrderItem(StoreOrderId,CartItemId,ProductId,Quantity,UnitPriceAtOrder)
          VALUES(@delivered,@item,@productId,3,5),(@cancelled,@item,@productId,100,5);
          COMMIT;""", product=product, patient=patient, patient2=patient2)

        def counts():
            total = scalar("SELECT COUNT(*) n FROM dbo.[User]")
            doctors = scalar("SELECT COUNT(*) n FROM dbo.DoctorProfile")
            for query, expected, label in [
                ("كم عدد المستخدمين بالموقع؟", total, "العدد"),
                ("قديش عدد المستخدمين؟", total, "العدد"),
                ("كم دكتور مسجل عنا؟", doctors, "العدد")]:
                check(number(rows(query)[0], label) == expected, query)
            check(number(rows("How many users are there?", "en")[0], "Count") == total, "English count")
            for phrase, table in [("كم ممرض مسجل؟", "NurseProfile"), ("كم صيدلية مسجلة؟", "Pharmacy")]:
                check(number(rows(phrase)[0], "العدد") == scalar(f"SELECT COUNT(*) n FROM dbo.{table}"), phrase)
        scenario("admin user and doctor counts", counts)

        def applications():
            pending = rows("مين بانتظار الموافقة؟")
            check(any(marker in r["title"] for r in pending), "pending fixture missing")
            pending_ids = {r["id"] for r in sql("SELECT ApplicationID id FROM dbo.ProfessionalApplication WHERE Status='Pending Verification'")}
            check(all(int(re.match(r"#(\d+)", r["title"])[1]) in pending_ids for r in pending), "only pending applications")
            missing = rows("شو الوثائق الناقصة؟")
            check(any(marker in r["title"] for r in missing), "missing document fixture")
        scenario("pending applications and missing documents", applications)

        def bookings():
            expected = scalar("""SELECT (SELECT COUNT(*) FROM dbo.Appointment WHERE CreatedAt>=@start AND CreatedAt<@end)
              +(SELECT COUNT(*) FROM dbo.CareRequest WHERE CreatedAt>=@start AND CreatedAt<@end) n""",
              start=utc(today), end=utc(today + timedelta(days=1)))
            check(number(rows("كم حجز صار اليوم؟")[0], "الإجمالي") == expected, "today created bookings")
        scenario("Jordan date booking count", bookings)

        def rankings():
            eligible = """WITH eligible AS (
              SELECT o.StoreOrderId,COALESCE(o.DeliveredAt,
                (SELECT MAX(p.PaidAt) FROM dbo.Payment p WHERE p.StoreOrderID=o.StoreOrderId AND p.Status='Succeeded'),
                o.CreatedAt) soldAt FROM dbo.StoreOrder o
              WHERE o.Status IN ('Pending','Confirmed','Preparing','Out for Delivery','Completed','Delivered','Placed','Processing','Accepted')
              AND NOT EXISTS(SELECT 1 FROM dbo.Payment p WHERE p.StoreOrderID=o.StoreOrderId AND p.Status IN ('Refunded','Reversed'))
              AND ((o.Status IN ('Completed','Delivered') AND NOT EXISTS(SELECT 1 FROM dbo.Payment p WHERE p.StoreOrderID=o.StoreOrderId))
                OR (o.TotalAmount>0 AND (SELECT COALESCE(SUM(p.Amount),0) FROM dbo.Payment p
                  WHERE p.StoreOrderID=o.StoreOrderId AND p.Status='Succeeded' AND p.PaidAt IS NOT NULL)>=o.TotalAmount))
            ) """
            expected = sql(eligible + """SELECT p.ProductName name,SUM(i.Quantity) n FROM dbo.StoreOrderItem i
              JOIN eligible o ON o.StoreOrderId=i.StoreOrderId JOIN dbo.Product p ON p.ProductId=i.ProductId
              GROUP BY p.ProductId,p.ProductName ORDER BY SUM(i.Quantity) DESC,p.ProductName""")
            highest = max((r["n"] for r in expected), default=0)
            expected = [r for r in expected if r["n"] == highest]
            ranked = rows("شو أكثر منتج انباع؟")
            check([(r["title"], number(r, "الوحدات المباعة")) for r in ranked] ==
                  [(r["name"], r["n"]) for r in expected], "eligible sales ranking")
            demand = rows("شو أكثر خدمة عليها طلب؟")
            check(bool(demand), "service demand empty despite fixture")
            values = [number(r, "الطلبات المنشأة") for r in demand]
            check(values == sorted(values, reverse=True), "service ranking order")
            totals = sql(eligible + """SELECT COUNT(DISTINCT i.ProductId) products,COALESCE(SUM(i.Quantity),0) units
              FROM dbo.StoreOrderItem i JOIN eligible o ON o.StoreOrderId=i.StoreOrderId
              WHERE o.soldAt>=@start AND o.soldAt<@end""",
              start=utc(month), end=utc(next_month))[0]
            counted = rows("How many products were sold this month?", "en")[0]
            check(number(counted, "Distinct products") == totals["products"] and
                  number(counted, "Units sold") == totals["units"], "full sales count before pagination")
        scenario("sales and service demand rankings", rankings)

        def stock():
            expected = scalar("SELECT COUNT(*) n FROM dbo.Product WHERE IsActive=1 AND StockQuantity=0")
            found = rows("شو المنتجات اللي خلصت؟")
            check(number(found[0], "العدد") == expected, "zero stock count")
            check(any(r["title"] == product for r in found), "zero stock fixture")
            check(all("المخزون: 0" in r["lines"] for r in found[1:]), "nonzero stock leaked")
            check(number(rows("كم منتج خلص؟")[0], "العدد") == expected, "zero stock count")
            historical = chat("admin", "كم منتج خلص اليوم؟")
            check(not historical.get("action") and "لا تتوفر لقطات تاريخية" in historical["message"], "no invented stock history")
        scenario("zero stock filtering", stock)

        def finance():
            amounts = []
            for start, end in [(month, next_month), (previous, month)]:
                amount = scalar("""SELECT COALESCE((SELECT SUM(c.CommissionAmount) FROM dbo.Commission c
                  JOIN dbo.Payment p ON p.PaymentID=c.PaymentID WHERE p.Status='Succeeded' AND p.PaidAt>=@start AND p.PaidAt<@end
                  AND (p.AppointmentID IS NOT NULL OR p.CareRequestID IS NOT NULL OR p.PharmacyOrderID IS NOT NULL)),0)
                  + COALESCE((SELECT SUM(p.Amount) FROM dbo.Payment p WHERE p.Status='Succeeded' AND p.PaidAt>=@start
                  AND p.PaidAt<@end AND (p.AIUsageID IS NOT NULL OR (p.StoreOrderID IS NOT NULL AND p.AIUsageID IS NULL))),0) n""",
                  start=utc(start), end=utc(end))
                amounts.append(float(amount))
            found = rows("قارن أرباح هاد الشهر بالشهر الماضي")
            money = lambda n: f"{n:,.2f} د.أ"
            check("إجمالي إيرادات المنصة: " + money(amounts[0]) in found[0]["lines"], "current revenue")
            check("إجمالي إيرادات المنصة: " + money(amounts[1]) in found[1]["lines"], "previous revenue")
            check("الفرق: " + money(amounts[0] - amounts[1]) in found[2]["lines"], "revenue difference")
            percent = next(x for x in found[2]["lines"] if x.startswith("نسبة التغير: "))
            check(("غير محددة" in percent) if amounts[1] == 0 else "%" in percent, "percentage validity")
        scenario("monthly commission comparison against ledger", finance)

        def contacts():
            expected = scalar("SELECT COUNT(*) n FROM dbo.ContactMessage WHERE CreatedAt>=@start AND CreatedAt<@end",
                              start=utc(today), end=utc(today + timedelta(days=1)))
            found = rows("لخصلي رسائل التواصل اليوم")
            check(number(found[0], "العدد") == expected, "contact date count")
            check(any("مقتطف الرسالة:" in line for row in found for line in row["lines"]), "message excerpts")
        scenario("contact summary date filter", contacts)

        def contact_draft():
            sql("""INSERT dbo.ContactMessage(SubmissionId,UserId,SenderName,SenderEmail,Subject,Body,Type,CreatedAt,IsRead,ConsentToPublish)
              SELECT NEWID(),UserID,FullName,Email,@subject,N'Please review my delayed delivery.', 'Complaint',SYSUTCDATETIME(),0,0
              FROM dbo.[User] WHERE Email=@patient""", subject=marker + " delivery complaint", patient=patient)
            unread = scalar("SELECT COUNT(*) n FROM dbo.ContactMessage WHERE IsRead=0")
            reply = chat("admin", "كم رسالة غير مقروءة؟")
            check(not reply.get("action") and str(unread) in reply["message"], "unread count")
            complaints = rows("فرجيني الشكاوى")
            check(any(marker in row["title"] for row in complaints), "complaint list")
            before = scalar("SELECT COUNT(*) n FROM dbo.ContactReply r JOIN dbo.ContactMessage m ON m.Id=r.ContactMessageId WHERE m.SenderEmail=@patient", patient=patient)
            draft = chat("admin", "اكتبلي رد على أول شكوى")
            check(not draft.get("action") and marker in draft["message"] and "رد مقترح" in draft["message"]
                  and "الطلب والتوصيل" in draft["message"], "selected complaint draft: " + str(draft))
            after = scalar("SELECT COUNT(*) n FROM dbo.ContactReply r JOIN dbo.ContactMessage m ON m.Id=r.ContactMessageId WHERE m.SenderEmail=@patient", patient=patient)
            check(before == after, "draft must not send a reply")
        scenario("unread counts and private complaint draft", contact_draft)

        def ai_revenue():
            sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
              INSERT dbo.AIUsage(UserID,FreeSendsUsed,PaidAccessExpiresAt,UpdatedAt)
              SELECT UserID,3,DATEADD(day,1,SYSUTCDATETIME()),SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@patient;
              DECLARE @usage int=CONVERT(int,SCOPE_IDENTITY()), @user int=(SELECT UserID FROM dbo.[User] WHERE Email=@patient);
              INSERT dbo.Payment(UserID,AIUsageID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
              VALUES(@user,@usage,12.34,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME()),
                    (@user,@usage,23.45,'Test','Pending',NULL,SYSUTCDATETIME()); COMMIT;""", patient=patient)
            amount = float(scalar("SELECT COALESCE(SUM(Amount),0) n FROM dbo.Payment WHERE AIUsageID IS NOT NULL AND Status='Succeeded' AND PaidAt IS NOT NULL"))
            dashboard = clients["admin"].ok("/api/admin/dashboard")
            revenue = clients["admin"].ok("/api/admin/revenue")
            check(float(dashboard["aiRevenue"]) == amount and float(revenue["aiRevenue"]) == amount, "AI ledger dashboard")
            result = chat("admin", "كم دخل الموقع من اشتراكات AI؟")
            check(not result.get("action") and f"{amount:,.2f} د.أ" in result["message"], "AI revenue direct answer")
            invoices = clients["patient"].ok("/api/payments/paypal/invoices")["invoices"]
            check(any(i["serviceType"] == "ai" and float(i["amountJod"]) == 12.34 for i in invoices)
                  and not any(i["serviceType"] == "ai" and float(i["amountJod"]) == 23.45 for i in invoices), "paid AI invoice only")
            check(clients["patient"].ok("/api/ai/usage").get("hasPaidAccess") is True, "subscription status returned")
        scenario("synthetic verified AI payment, dashboard and invoice", ai_revenue)

        def subscriptions():
            expected = scalar("SELECT COUNT(DISTINCT UserID) n FROM dbo.AIUsage WHERE PaidAccessExpiresAt>SYSUTCDATETIME()")
            check(number(rows("كم شخص مشترك بالـ AI؟")[0], "المستخدمون") == expected, "active subscribers")
        scenario("active AI subscriptions", subscriptions)

        def contextual_period():
            rows("كم عدد المستخدمين هاد الشهر؟")
            prior = rows("والشهر الماضي؟")
            expected = scalar("SELECT COUNT(*) n FROM dbo.[User] WHERE CreatedAt>=@start AND CreatedAt<@end",
                              start=utc(previous), end=utc(month))
            check(number(prior[0], "العدد") == expected, "previous-month follow-up")
            current = scalar("SELECT COUNT(*) n FROM dbo.[User] WHERE CreatedAt>=@start AND CreatedAt<@end",
                             start=utc(month), end=utc(next_month))
            compared = rows("قارن عدد المستخدمين هاد الشهر بالشهر الماضي")
            check(len(compared) == 2 and number(compared[0], "العدد") == current and
                  number(compared[1], "العدد") == expected, "user count comparison")
        scenario("contextual period uses the previous metric", contextual_period)

        def payment_date():
            # A deposit collected this month for a visit scheduled next month.
            sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
              INSERT dbo.Appointment(PatientUserID,DoctorID,StartsAt,EndsAt,ConsultationFee,DepositAmount,Status,CreatedAt)
              SELECT u.UserID,d.DoctorID,CONVERT(datetime2,@at,126),DATEADD(minute,30,CONVERT(datetime2,@at,126)),30,6,'Pending',SYSUTCDATETIME()
              FROM dbo.[User] u CROSS JOIN dbo.DoctorProfile d JOIN dbo.[User] du ON du.UserID=d.UserID
              WHERE u.Email=@patient AND du.Email=@doctor;
              DECLARE @appointment int=CONVERT(int,SCOPE_IDENTITY());
              INSERT dbo.Payment(UserID,AppointmentID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
              SELECT UserID,@appointment,6,'Test','Succeeded',SYSUTCDATETIME(),SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@patient;
              COMMIT;""", at=str(next_month + timedelta(days=1)) + "T10:00:00", patient=patient,
              doctor=marker + "-doctor@example.test")
            expected = scalar("""SELECT COALESCE(SUM(p.Amount),0) n FROM dbo.Payment p
              JOIN dbo.Appointment a ON a.AppointmentID=p.AppointmentID JOIN dbo.DoctorProfile d ON d.DoctorID=a.DoctorID
              JOIN dbo.[User] u ON u.UserID=d.UserID WHERE u.Email=@doctor AND p.Status='Succeeded'
              AND p.PaidAt>=@start AND p.PaidAt<@end""", doctor=marker + "-doctor@example.test",
              start=utc(month), end=utc(next_month))
            response = chat("doctor", "كم المدفوعات المحصلة هاد الشهر؟")
            check(not response.get("action") and f"المحصل حسب تاريخ الدفع: {float(expected):,.2f} د.أ" in response["message"],
                  "payment-date ledger including future visits")
        scenario("doctor collections use payment date", payment_date)

        def access():
            status, _ = clients["doctor"].call("/api/ai/action", "POST", dict(action="AdminWorkspace",
                parameters=dict(section="analytics", metric="Users", operation="Count"), requestId=str(uuid.uuid4())))
            check(status == 400, "cross-role analytics must be denied")
            for role, phrase in [("doctor", "شو ساعات دوامي"), ("nurse", "شو الخدمات اللي بقدمها"),
                                  ("pharmacy", "شو الأدوية اللي خلصت؟")]:
                answer = chat(role, phrase)
                check((answer.get("action") or {}).get("type") == "WorkspaceRecords" or
                      "لا توجد" in answer.get("message", ""), role + " workspace")
        scenario("role isolation and professional queries", access)
    finally:
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DELETE i FROM dbo.StoreOrderItem i JOIN dbo.StoreOrder o ON o.StoreOrderId=i.StoreOrderId
            JOIN dbo.[User] u ON u.UserID=o.PatientUserId WHERE u.Email=@patient;
          DELETE FROM dbo.StoreOrder WHERE PatientUserId=(SELECT UserID FROM dbo.[User] WHERE Email=@patient);
          DELETE i FROM dbo.CartItem i JOIN dbo.Cart c ON c.CartId=i.CartId JOIN dbo.[User] u ON u.UserID=c.UserId WHERE u.Email=@patient;
          DELETE FROM dbo.Cart WHERE UserId=(SELECT UserID FROM dbo.[User] WHERE Email=@patient);
          COMMIT;""", patient=patient)


if __name__ == "__main__":
    try:
        fixture["main"](extra_checks=run)
    finally:
        for name, result in results:
            print(result, name, flush=True)
    if any(result != "PASS" for _, result in results):
        raise SystemExit(1)
