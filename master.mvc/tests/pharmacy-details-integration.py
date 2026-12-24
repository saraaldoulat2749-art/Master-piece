"""Pharmacy detail presentation checks in the isolated test database."""
import json
import os
from pathlib import Path
import runpy
import subprocess

fixture = runpy.run_path(str(Path(__file__).with_name("ai-role-integration.py")))


def check_browser(base, marker, password, clients, own, other):
    sql = fixture["sql"]
    email = marker + "-pharmacy@example.test"
    try:
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          INSERT dbo.PharmacyMedicine(PharmacyID,MedicineID,UnitPrice,IsListed)
          SELECT p.PharmacyID,(SELECT TOP 1 MedicineID FROM dbo.Medicine WHERE IsActive=1 ORDER BY MedicineID),3,1
          FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email;
          INSERT dbo.InventoryBatch(PharmacyMedicineID,BatchNumber,ExpiresAt,QuantityAvailable)
          SELECT m.PharmacyMedicineID,CONVERT(varchar(36),NEWID()),DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),42
          FROM dbo.PharmacyMedicine m JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID
          JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email;
          INSERT dbo.PharmacyOrderItem(PharmacyOrderID,PharmacyMedicineID,BatchID,Quantity,UnitPriceAtOrder)
          SELECT @order,m.PharmacyMedicineID,b.BatchID,1,3 FROM dbo.PharmacyMedicine m
          JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID JOIN dbo.[User] u ON u.UserID=p.UserID
          JOIN dbo.InventoryBatch b ON b.PharmacyMedicineID=m.PharmacyMedicineID WHERE u.Email=@email;
          COMMIT;""", email=email, order=own["order"])
        listing = sql("""SELECT m.PharmacyMedicineID id, m.PharmacyID pharmacy FROM dbo.PharmacyMedicine m
          JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID JOIN dbo.[User] u ON u.UserID=p.UserID
          WHERE u.Email=@email""", email=email)[0]
        stock_url = f"/api/pharmacy/{listing['pharmacy']}/inventory/{listing['id']}/stock"
        if clients["pharmacy2"].call(stock_url, "PATCH", {"quantity": 1})[0] != 403:
            raise AssertionError("Another pharmacy could change stock")
        if clients["pharmacy"].call(stock_url, "PATCH", {"quantity": -1})[0] != 400:
            raise AssertionError("Invalid stock was accepted")
        session = next(c.value for c in clients["pharmacy"].cookies if c.name == "CarePlus.Mvc.Session")
        subprocess.run(["node", str(fixture["ROOT"] / "tests/pharmacy-details-browser.mjs")],
            cwd=fixture["ROOT"], check=True, timeout=120,
            env=dict(os.environ, PHARMACY_DETAILS_TEST=json.dumps(dict(base=base, sessions=dict(pharmacy=session)))))
        quantity = sql("""SELECT SUM(b.QuantityAvailable) quantity FROM dbo.InventoryBatch b
          JOIN dbo.PharmacyMedicine m ON m.PharmacyMedicineID=b.PharmacyMedicineID
          JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email""", email=email)[0]["quantity"]
        if quantity != 39:
            raise AssertionError("Stock update was not saved")
    finally:
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DELETE i FROM dbo.PharmacyOrderItem i JOIN dbo.PharmacyMedicine m ON m.PharmacyMedicineID=i.PharmacyMedicineID
          JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email;
          DELETE b FROM dbo.InventoryBatch b JOIN dbo.PharmacyMedicine m ON m.PharmacyMedicineID=b.PharmacyMedicineID
          JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email;
          DELETE m FROM dbo.PharmacyMedicine m JOIN dbo.Pharmacy p ON p.PharmacyID=m.PharmacyID
          JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email; COMMIT;""", email=email)


if __name__ == "__main__":
    fixture["main"](check_browser)
