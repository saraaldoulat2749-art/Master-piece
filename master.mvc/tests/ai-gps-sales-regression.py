"""Focused GPS and store-sales regression. Uses disposable CarePlusSystemDB_Test fixtures."""
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
fixture = runpy.run_path(str(ROOT / "tests/ai-role-integration.py"))
sql = fixture["sql"]
failures = []


def check(name, condition, detail=None):
    print(("PASS " if condition else "FAIL ") + name + ("" if condition else " " + str(detail)), flush=True)
    if not condition:
        failures.append(name)


def run(base, marker, password, clients, own, other):
    patient = marker + "-patient@example.test"
    pharmacy = marker + "-pharmacy@example.test"
    try:
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          UPDATE p SET AddressText=N'Irbid',Latitude=32.55,Longitude=35.85
          FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@pharmacy;
          UPDATE p SET AddressText=N'Amman',Latitude=31.95,Longitude=35.91
          FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID
          WHERE u.Email=@marker + '-pharmacy2@example.test';
          INSERT dbo.Product(CategoryID,ProductName,UnitPrice,StockQuantity,IsActive)
          SELECT MIN(CategoryID),@marker + ' second',5,999,1 FROM dbo.Category;
          DECLARE @user int=(SELECT UserID FROM dbo.[User] WHERE Email=@patient);
          DECLARE @first int=(SELECT ProductId FROM dbo.Product WHERE ProductName=@marker + ' product');
          DECLARE @second int=(SELECT ProductId FROM dbo.Product WHERE ProductName=@marker + ' second');
          INSERT dbo.Cart(UserId,UpdatedAt) VALUES(@user,SYSUTCDATETIME());
          DECLARE @cart int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.CartItem(CartId,ProductId,Quantity) VALUES(@cart,@first,1),(@cart,@second,1);
          DECLARE @a int=(SELECT CartItemId FROM dbo.CartItem WHERE CartId=@cart AND ProductId=@first);
          DECLARE @b int=(SELECT CartItemId FROM dbo.CartItem WHERE CartId=@cart AND ProductId=@second);
          DECLARE @orders TABLE(id int, n int);
          INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
          OUTPUT inserted.StoreOrderId,1 INTO @orders
          VALUES(@user,@marker,20,'Pending','Not Started',SYSUTCDATETIME(),NULL);
          INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
          OUTPUT inserted.StoreOrderId,2 INTO @orders
          VALUES(@user,@marker,10,'Pending','Not Started',SYSUTCDATETIME(),NULL);
          INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
          OUTPUT inserted.StoreOrderId,3 INTO @orders
          VALUES(@user,@marker,500,'Pending','Not Started',SYSUTCDATETIME(),NULL);
          INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
          OUTPUT inserted.StoreOrderId,4 INTO @orders
          VALUES(@user,@marker,500,'Cancelled','Cancelled',SYSUTCDATETIME(),NULL);
          INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
          OUTPUT inserted.StoreOrderId,5 INTO @orders
          VALUES(@user,@marker,500,'Completed','Delivered',SYSUTCDATETIME(),SYSUTCDATETIME());
          INSERT dbo.StoreOrder(PatientUserId,DeliveryAddressSnapshot,TotalAmount,Status,DeliveryStatus,CreatedAt,DeliveredAt)
          OUTPUT inserted.StoreOrderId,6 INTO @orders
          VALUES(@user,@marker,500,'Pending','Not Started',SYSUTCDATETIME(),NULL);
          INSERT dbo.StoreOrderItem(StoreOrderId,CartItemId,ProductId,Quantity,UnitPriceAtOrder)
          SELECT id,CASE WHEN n=1 THEN @a ELSE @b END,CASE WHEN n=1 THEN @first ELSE @second END,
            CASE WHEN n=1 THEN 4 WHEN n=2 THEN 2 ELSE 100 END,5 FROM @orders;
          INSERT dbo.Payment(UserID,StoreOrderID,Amount,PaymentMethod,Status,PaidAt,CreatedAt)
          SELECT @user,id,CASE WHEN n=1 THEN 20 WHEN n=2 THEN 10 WHEN n=6 THEN 5 ELSE 500 END,'Test',
            CASE WHEN n=5 THEN 'Failed' ELSE 'Succeeded' END,
            CASE WHEN n=5 THEN NULL ELSE SYSUTCDATETIME() END,SYSUTCDATETIME()
          FROM @orders WHERE n<>3;
          COMMIT;""", marker=marker, patient=patient, pharmacy=pharmacy)
        expected = sql("""WITH sales AS (
          SELECT p.ProductId,p.ProductName name,SUM(i.Quantity) units FROM dbo.StoreOrderItem i
          JOIN dbo.StoreOrder o ON o.StoreOrderId=i.StoreOrderId JOIN dbo.Product p ON p.ProductId=i.ProductId
          WHERE o.Status IN ('Pending','Confirmed','Preparing','Out for Delivery','Completed','Delivered','Placed','Processing','Accepted')
          AND NOT EXISTS(SELECT 1 FROM dbo.Payment r WHERE r.StoreOrderID=o.StoreOrderId AND r.Status IN ('Refunded','Reversed'))
          AND ((o.Status IN ('Completed','Delivered') AND NOT EXISTS
            (SELECT 1 FROM dbo.Payment legacy WHERE legacy.StoreOrderID=o.StoreOrderId)) OR
            (SELECT COALESCE(SUM(paid.Amount),0) FROM dbo.Payment paid
              WHERE paid.StoreOrderID=o.StoreOrderId AND paid.Status='Succeeded' AND paid.PaidAt IS NOT NULL)>=o.TotalAmount)
          GROUP BY p.ProductId,p.ProductName)
          SELECT name,units FROM sales WHERE units=(SELECT MAX(units) FROM sales) ORDER BY name""")
        for message, language in [("شو أكثر منتج انباع؟", "ar"), ("What is the best-selling product?", "en")]:
            reply = clients["admin"].ok("/api/ai/widget-chat", "POST", dict(message=message, language=language,
                requestId=str(uuid.uuid4()), conversationKey=str(uuid.uuid4()), consent=True))
            rows = reply.get("action", {}).get("records", [])
            label = "الوحدات المباعة: " if language == "ar" else "Units sold: "
            actual = {(r["title"], int(x[len(label):])) for r in rows for x in r["lines"] if x.startswith(label)}
            check(message, actual == {(r["name"], r["units"]) for r in expected}, reply.get("message"))
        response = clients["admin"].ok("/api/ai/action", "POST", dict(action="AdminWorkspace",
            parameters=dict(section="analytics", metric="ProductSales", operation="Rank", period="range",
                            **{"from": "1900-01-01", "to": "1900-01-02"}, language="ar"),
            requestId=str(uuid.uuid4())))
        check("empty sales period is explained", not response.get("data") and
              ("مبيعات" in response.get("message", "") or "sales" in response.get("message", "").lower()), response)
        now = int(time.time() * 1000)
        def gps(**changes):
            data = dict(latitude=32.55, longitude=35.85, accuracyMeters=5000, locationTimestamp=now,
                        locationConsent=True, radiusKm=10, sort="distance")
            data.update(changes)
            return clients["patient"].call("/api/ai/pharmacy-search", "POST", data)
        status, result = gps()
        pharmacies = result.get("pharmacies", [])
        check("approximate fresh fix accepted with actual distance", status == 200 and
              any(p["name"] == marker + " pharmacy" and p["distanceKm"] == 0 for p in pharmacies), status)
        check("radius excludes distant pharmacies", status == 200 and
              not any(p["name"] == marker + " pharmacy2" for p in pharmacies) and
              all(p.get("distanceKm") is not None and p["distanceKm"] <= 10 for p in pharmacies), status)
        for name, changes in [("consent required", dict(locationConsent=False)),
                              ("stale rejected", dict(locationTimestamp=now-180000)),
                              ("invalid accuracy rejected", dict(accuracyMeters=10001)),
                              ("invalid coordinates rejected", dict(latitude=91))]:
            status, _ = gps(**changes)
            check(name, status == 400, status)
        if "--browser" in sys.argv:
            browser = subprocess.run(["node", str(ROOT / "tests/ai-gps-sales-browser.mjs"), base,
                patient, password, marker], cwd=ROOT, timeout=120)
            check("browser suite", browser.returncode == 0, browser.returncode)
    finally:
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DECLARE @orders TABLE(id int);
          INSERT @orders SELECT StoreOrderId FROM dbo.StoreOrder WHERE DeliveryAddressSnapshot=@marker;
          DELETE FROM dbo.Payment WHERE StoreOrderID IN (SELECT id FROM @orders);
          DELETE FROM dbo.StoreOrderItem WHERE StoreOrderId IN (SELECT id FROM @orders);
          DELETE FROM dbo.StoreOrder WHERE StoreOrderId IN (SELECT id FROM @orders);
          DELETE i FROM dbo.CartItem i JOIN dbo.Cart c ON c.CartId=i.CartId
            JOIN dbo.[User] u ON u.UserID=c.UserId WHERE u.Email=@patient;
          DELETE c FROM dbo.Cart c JOIN dbo.[User] u ON u.UserID=c.UserId WHERE u.Email=@patient;
          DELETE FROM dbo.Product WHERE ProductName=@marker + ' second';
          COMMIT;""", marker=marker, patient=patient)


fixture["main"](run)
print("Failures:", failures, flush=True)
if failures and "--baseline" not in sys.argv:
    sys.exit(1)
