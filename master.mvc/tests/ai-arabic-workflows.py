"""SQL-backed Arabic workflow checks. Only disposable CarePlusSystemDB_Test fixtures."""
import os
from pathlib import Path
import runpy
import subprocess
import uuid
from datetime import datetime, timedelta, timezone

ROOT = Path(__file__).resolve().parents[1]
role_tests = runpy.run_path(str(ROOT / "tests/ai-role-integration.py"))
sql = role_tests["sql"]


def exercise(base, marker, password, clients, own, other):
    # The role fixture owns these accounts. Additional rows are removed before
    # its cleanup, including on an assertion or browser failure.
    params = dict(marker=marker, doctor=marker + "-doctor@example.test", doctor2=marker + "-doctor2@example.test",
                  nurse=marker + "-nurse@example.test", pharmacy=marker + "-pharmacy@example.test")
    try:
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          INSERT dbo.Specialty(SpecialtyName) VALUES(N'Otolaryngology ' + @marker);
          DECLARE @specialty int=CONVERT(int,SCOPE_IDENTITY());
          DECLARE @doctorId int=(SELECT d.DoctorID FROM dbo.DoctorProfile d JOIN dbo.[User] u ON u.UserID=d.UserID WHERE u.Email=@doctor);
          UPDATE d SET SpecialtyID=@specialty,ConsultationFee=CASE WHEN u.Email=@doctor THEN 30 ELSE 50 END
          FROM dbo.DoctorProfile d JOIN dbo.[User] u ON u.UserID=d.UserID
          WHERE u.Email IN (@doctor, @doctor2);
          INSERT dbo.DoctorSchedule(DoctorID,DayOfWeek,StartTime,EndTime)
          SELECT @doctorId,v.day,'09:00','17:00' FROM (VALUES(1),(2),(3),(4),(5),(6),(7)) v(day)
          WHERE NOT EXISTS(SELECT 1 FROM dbo.DoctorSchedule s WHERE s.DoctorID=@doctorId AND s.DayOfWeek=v.day);
          DECLARE @nurseId int=(SELECT n.NurseID FROM dbo.NurseProfile n JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.Email=@nurse);
          INSERT dbo.NurseSchedule(NurseID,DayOfWeek,StartTime,EndTime)
          SELECT @nurseId,v.day,'09:00','17:00' FROM (VALUES(1),(2),(3),(4),(5),(6),(7)) v(day);
          INSERT dbo.CarePlusUserProfile(UserID,Details)
          SELECT u.UserID,CONCAT('{"careServiceIds":[',s.CareServiceID,']}') FROM dbo.[User] u CROSS JOIN dbo.CareService s
          WHERE u.Email=@nurse AND s.ServiceName='Home Nursing Visit' AND s.IsActive=1;
          UPDATE p SET Latitude=31.95,Longitude=35.91 FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@pharmacy;
          INSERT dbo.Medicine(MedicineName,Strength,DosageForm,IsActive) VALUES(N'Panadol ' + @marker,'500 mg','Tablet',1);
          DECLARE @medicine int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.PharmacyMedicine(PharmacyID,MedicineID,UnitPrice,IsListed)
          SELECT p.PharmacyID,@medicine,3,1 FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@pharmacy;
          DECLARE @listing int=CONVERT(int,SCOPE_IDENTITY());
          INSERT dbo.InventoryBatch(PharmacyMedicineID,BatchNumber,ExpiresAt,QuantityAvailable)
          VALUES(@listing,'TEST',DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),10);
          COMMIT;""", **params)
        def action(role, name, parameters, **extra):
            return clients[role].call("/api/ai/action", "POST", dict(action=name,
                parameters=parameters, requestId=str(uuid.uuid4()), **extra))

        # Exercise the public API contracts separately from the conversation
        # checks. Read-only directory actions are authorized for professionals.
        status, doctors = action("doctor", "SearchDoctors", dict(specialty="Otolaryngology " + marker))
        rows = doctors.get("data", [])
        if status != 200 or not rows:
            raise AssertionError("FAIL: ENT directory API")
        doctor_id = rows[0]["doctorID"]
        # Jordan uses UTC+03:00. Windows Python may not include the IANA tzdata package.
        date = (datetime.now(timezone(timedelta(hours=3))) + timedelta(days=3)).date().isoformat()
        status, slots = action("doctor", "GetAvailableSlots", dict(doctorId=doctor_id, date=date))
        if status != 200 or not slots.get("data"):
            raise AssertionError("FAIL: available slots API")
        print("PASS: doctor directory and availability APIs")

        def gps(lat, lon, radius=10):
            return dict(sort="distance", latitude=lat, longitude=lon, locationConsent=True,
                        locationTimestamp=int(datetime.now(timezone.utc).timestamp() * 1000), accuracyMeters=25, radiusKm=radius)
        for body, expected in ((dict(medicine="Panadol", locationConsent=False), "medicine"),
            (gps(31.95, 35.91), "nearby")):
            status, result = clients["patient"].call("/api/ai/pharmacy-search", "POST", body)
            if status != 200 or not any(p.get("name") == marker + " pharmacy" for p in result.get("pharmacies", [])):
                raise AssertionError("FAIL: pharmacy " + expected + " API")
        print("PASS: medication and nearby pharmacy APIs")

        # A second city has a known location for a controlled distance test.
        sql("""UPDATE p SET AddressText=N'University District, Irbid',Latitude=32.55,Longitude=35.85
          FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE u.Email=@email""",
          email=marker + "-pharmacy2@example.test")
        for body in (gps(32.55, 35.85),
                     dict(area="إربد", locationConsent=False)):
            status, result = clients["patient"].call("/api/ai/pharmacy-search", "POST", body)
            pharmacies = result.get("pharmacies", [])
            if status != 200 or not any(p.get("name") == marker + " pharmacy2" for p in pharmacies) \
                or any(p.get("name") == marker + " pharmacy" for p in pharmacies):
                raise AssertionError("FAIL: Irbid location excludes other cities")
            if body.get("sort") == "distance" and not all(p.get("cityOnly") or p.get("distanceKm") is not None for p in pharmacies):
                raise AssertionError("FAIL: missing distance must be labelled")
        print("PASS: Irbid GPS and Arabic city filters exclude other cities")
        stale = gps(32.55, 35.85)
        stale["locationTimestamp"] -= 180000
        status, _ = clients["patient"].call("/api/ai/pharmacy-search", "POST", stale)
        if status != 400:
            raise AssertionError("FAIL: stale GPS must be rejected")
        print("PASS: stale GPS rejected")
        selected_id = next(p["id"] for p in pharmacies if p.get("name") == marker + " pharmacy2")
        status, selected = clients["patient"].call(f"/api/pharmacy/search?pharmacyId={selected_id}")
        if status != 200 or [p["id"] for p in selected.get("pharmacies", [])] != [selected_id]:
            raise AssertionError("FAIL: selected pharmacy details API")
        print("PASS: selected pharmacy details stay scoped")

        if os.environ.get("AI_BROWSER_GPS_API_CHECK") == "1":
            subprocess.run(["node", str(ROOT / "tests/ai-arabic-browser.mjs"), base,
                marker + "-doctor@example.test", password, marker + "-patient@example.test", marker],
                cwd=ROOT, check=True, timeout=120)

        dll = ROOT / os.environ.get("AI_CHECK_DLL", "tests/HealthcareAgentChecks/bin/arabic-conversation-checks/HealthcareAgentChecks.dll")
        subprocess.run(["dotnet", str(dll), "--arabic-workflows", marker], cwd=ROOT, check=True, timeout=240)

        appointment_id = other["appointment"]
        params_cancel = dict(appointmentId=appointment_id)
        status, prepared = action("patient2", "CancelAppointment", params_cancel)
        if status != 200 or not prepared.get("requiresConfirmation"):
            raise AssertionError("FAIL: cancellation API confirmation")
        status, result = action("patient2", "CancelAppointment", params_cancel, confirmed=True,
            confirmationToken=prepared["confirmationToken"])
        saved = sql("SELECT Status FROM dbo.Appointment WHERE AppointmentID=@id", id=appointment_id)
        if status != 200 or not result.get("success") or saved[0]["Status"] != "Cancelled":
            raise AssertionError("FAIL: cancellation API persistence")
        print("PASS: confirmed cancellation API persisted")
        for role, message, expected in (
            ("doctor", "ورجيني مواعيدي اليوم", "WorkspaceRecords"),
            ("nurse", "شو عندي زيارات اليوم", "WorkspaceRecords"),
            ("pharmacy", "ورجيني طلبات الصيدلية", "WorkspaceRecords"),
            ("admin", "ورجيني المستخدمين", "WorkspaceRecords"),
        ):
            status, result = clients[role].call("/api/ai/widget-chat", "POST", dict(message=message,
                language="ar", requestId=str(uuid.uuid4()), conversationKey=str(uuid.uuid4()), consent=True))
            if status != 200 or result.get("action", {}).get("type") != expected:
                raise AssertionError(f"FAIL: {role} Arabic workspace, HTTP {status}")
            print("PASS: " + role + " Arabic workspace API")
        status, _ = clients["doctor"].call("/api/ai/action", "POST", dict(action="AdminWorkspace",
            parameters=dict(section="users"), requestId=str(uuid.uuid4())))
        if status != 400:
            raise AssertionError("FAIL: cross-role admin access")
        print("PASS: cross-role admin API denied")
        if os.environ.get("AI_BROWSER_LOCATION_CHECK") == "1":
            subprocess.run(["node", str(ROOT / "tests/ai-arabic-browser.mjs"), base,
                marker + "-doctor@example.test", password, marker + "-patient@example.test"],
                cwd=ROOT, check=True, timeout=120)
        if os.environ.get("AI_BROWSER_CHECK") == "1":
            # A test-only entitlement keeps the eight UI checks independent
            # of the three-message quota. No payment or production data is touched.
            sql("""IF OBJECT_ID(N'dbo.AIUsageRequest', N'U') IS NOT NULL
              AND NOT EXISTS(SELECT 1 FROM dbo.AIUsage WHERE UserID=(SELECT UserID FROM dbo.[User] WHERE Email=@patient))
              INSERT dbo.AIUsage(UserID,FreeSendsUsed,PaidAccessExpiresAt,UpdatedAt)
              SELECT UserID,0,DATEADD(day,1,SYSUTCDATETIME()),SYSUTCDATETIME() FROM dbo.[User] WHERE Email=@patient;""",
                patient=marker + "-patient@example.test")
            before = sql("""SELECT COUNT(*) AS n FROM dbo.Appointment a JOIN dbo.[User] u ON u.UserID=a.PatientUserID
              WHERE u.Email=@patient AND a.Status='Cancelled'""", patient=marker + "-patient@example.test")[0]["n"]
            subprocess.run(["node", str(ROOT / "tests/ai-arabic-browser.mjs"), base,
                            marker + "-doctor@example.test", password,
                            marker + "-patient@example.test"], cwd=ROOT, check=True, timeout=120)
            after = sql("""SELECT COUNT(*) AS n FROM dbo.Appointment a JOIN dbo.[User] u ON u.UserID=a.PatientUserID
              WHERE u.Email=@patient AND a.Status='Cancelled'""", patient=marker + "-patient@example.test")[0]["n"]
            if after != before + 1:
                raise AssertionError("FAIL: browser cancellation was not persisted")
            print("PASS: browser cancellation persisted in SQL")
    finally:
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DELETE b FROM dbo.InventoryBatch b JOIN dbo.PharmacyMedicine p ON p.PharmacyMedicineID=b.PharmacyMedicineID
          JOIN dbo.Medicine m ON m.MedicineID=p.MedicineID WHERE m.MedicineName=N'Panadol ' + @marker;
          DELETE p FROM dbo.PharmacyMedicine p JOIN dbo.Medicine m ON m.MedicineID=p.MedicineID WHERE m.MedicineName=N'Panadol ' + @marker;
          DELETE FROM dbo.Medicine WHERE MedicineName=N'Panadol ' + @marker;
          DELETE s FROM dbo.NurseSchedule s JOIN dbo.NurseProfile n ON n.NurseID=s.NurseID
          JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.Email=@nurse;
          -- Restore the fixture doctor before removing the added specialty.
          UPDATE d SET SpecialtyID=(SELECT MIN(SpecialtyID) FROM dbo.Specialty WHERE SpecialtyName<>N'Otolaryngology ' + @marker)
          FROM dbo.DoctorProfile d JOIN dbo.[User] u ON u.UserID=d.UserID WHERE u.Email IN (@doctor, @doctor2)
          AND d.SpecialtyID IN (SELECT SpecialtyID FROM dbo.Specialty WHERE SpecialtyName=N'Otolaryngology ' + @marker);
          DELETE FROM dbo.Specialty WHERE SpecialtyName=N'Otolaryngology ' + @marker;
          COMMIT;""", **params)


if __name__ == "__main__":
    role_tests["main"](extra_checks=exercise)
