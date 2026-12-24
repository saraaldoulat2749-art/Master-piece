"""Browser theme checks with disposable accounts in CarePlusSystemDB_Test only."""
import hashlib, json, os, runpy, secrets, socket, subprocess, time, uuid
from pathlib import Path

h = runpy.run_path(str(Path(__file__).with_name("contact-integration.py")))
root, sql, Client = h["ROOT"], h["sql"], h["Client"]
marker = "theme-" + uuid.uuid4().hex
roles = ["patient", "doctor", "nurse", "pharmacy", "admin"]
emails = {r: marker + "-" + r + "@example.test" for r in roles}
password = uuid.uuid4().hex + "Aa1!"
onboarding = {}
onboard_emails = {}
if os.environ.get("THEME_VISUAL_AUDIT"):
    for role in ("doctor", "nurse", "pharmacy"):
        onboarding[role] = secrets.token_urlsafe(32)
        onboard_emails["on" + role] = marker + "-onboard-" + role + "@example.test"
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
base = f"http://127.0.0.1:{port}"
env = dict(os.environ, ASPNETCORE_ENVIRONMENT="Testing", ASPNETCORE_URLS=base,
           ConnectionStrings__CarePlusDatabase=h["CONNECTION"], Smtp__Username=" ")
dll = Path(os.environ.get("THEME_TEST_DLL", str(root / "bin/theme-verification/CarePlus.Mvc.dll")))
if not dll.is_file():
    raise RuntimeError("Build the test host first")
assert sql("SELECT DB_NAME() AS db")[0]["db"] == "CarePlusSystemDB_Test"
process = subprocess.Popen(["dotnet", str(dll)], cwd=root, env=env, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
try:
    guest = Client(base)
    for _ in range(90):
        if process.poll() is not None: raise RuntimeError("Test host exited")
        try:
            if guest.call("/api/auth/antiforgery")[0] == 200: break
        except OSError: pass
        time.sleep(1)
    else: raise RuntimeError("Test host startup timeout")
    guest.ok("/api/auth/register", "POST", dict(name=marker, email=emails["patient"], phone="0790000000",
                                                password=password, role="patient"))
    sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
      INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive)
      SELECT r.RoleID,@marker+' '+r.RoleName,@marker+'-'+LOWER(r.RoleName)+'@example.test',
        u.PasswordHash,'0790000000',1 FROM dbo.[Role] r CROSS JOIN dbo.[User] u
      WHERE u.Email=@patient AND r.RoleName IN ('Doctor','Nurse','Pharmacy','Admin');
      INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,LicenseNumber,LicenseExpiresAt,CreatedAt)
      SELECT UserID,RoleID,'Approved','THEME-TEST',DATEADD(year,1,SYSUTCDATETIME()),SYSUTCDATETIME()
      FROM dbo.[User] WHERE Email IN (@doctor,@nurse,@pharmacy);
      INSERT dbo.DoctorProfile(UserID,SpecialtyID,ClinicName,ClinicAddress,ConsultationFee,IsAvailable)
      SELECT UserID,(SELECT MIN(SpecialtyID) FROM dbo.Specialty),'Test','Test',30,1 FROM dbo.[User] WHERE Email=@doctor;
      INSERT dbo.NurseProfile(UserID,ServiceArea,HourlyRate,IsAvailable)
      SELECT UserID,'Amman',12,1 FROM dbo.[User] WHERE Email=@nurse;
      INSERT dbo.Pharmacy(UserID,PharmacyName,AddressText,IsOpen,IsActive)
      SELECT UserID,'Test','Test',1,1 FROM dbo.[User] WHERE Email=@pharmacy;
      COMMIT;""", marker=marker, **emails)
    # Disposable draft registrations for rendering the real onboarding forms.
    # These use the same token hash and expiry shape as AccountService.RegisterAsync.
    if onboarding:
        details = {}
        for role, token in onboarding.items():
            details["details" + role] = json.dumps(dict(selectedRole=role,
                onboardingTokenHash=hashlib.sha256(token.encode()).hexdigest().upper(),
                onboardingTokenExpiresAt=int(time.time()) + 7200, applicationId=0))
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive)
          SELECT p.RoleID,@marker,v.email,p.PasswordHash,'0790000000',0
          FROM dbo.[User] p CROSS JOIN (VALUES (@ondoctor),(@onnurse),(@onpharmacy)) v(email)
          WHERE p.Email=@patient;
          INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,CreatedAt)
          SELECT u.UserID,r.RoleID,'Draft',SYSUTCDATETIME() FROM dbo.[User] u
          JOIN dbo.[Role] r ON LOWER(r.RoleName)=CASE u.Email
            WHEN @ondoctor THEN 'doctor' WHEN @onnurse THEN 'nurse' WHEN @onpharmacy THEN 'pharmacy' END
          WHERE u.Email IN (@ondoctor,@onnurse,@onpharmacy);
          INSERT dbo.CarePlusUserProfile(UserID,Details)
          SELECT UserID,JSON_MODIFY(CASE Email WHEN @ondoctor THEN @detailsdoctor
            WHEN @onnurse THEN @detailsnurse ELSE @detailspharmacy END,'$.applicationId',
            (SELECT TOP 1 ApplicationID FROM dbo.ProfessionalApplication a WHERE a.UserID=u.UserID ORDER BY ApplicationID DESC))
          FROM dbo.[User] u WHERE Email IN (@ondoctor,@onnurse,@onpharmacy);
          COMMIT;""", marker=marker, patient=emails["patient"], **onboard_emails, **details)
    cookies = {}
    for role in roles:
        client = Client(base)
        client.ok("/api/auth/login", "POST", dict(email=emails[role], password=password))
        cookies[role] = next(c.value for c in client.cookies if c.name == "CarePlus.Mvc.Session")
    pages = json.loads((root / "Routing/page-routes.json").read_text(encoding="utf-8"))
    subprocess.run(["node", str(root / ("tests/theme-visual-audit.mjs" if os.environ.get("THEME_VISUAL_AUDIT") else "tests/theme-browser.mjs"))], cwd=root, check=True,
        input=json.dumps(dict(base=base, cookies=cookies, pages=pages, onboarding=onboarding)), text=True, encoding="utf-8", timeout=3600)
finally:
    process.terminate()
    try: process.wait(timeout=15)
    except subprocess.TimeoutExpired: process.kill(); process.wait()
    sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
      DECLARE @ids TABLE(id int); INSERT @ids SELECT UserID FROM dbo.[User] WHERE Email IN (@patient,@doctor,@nurse,@pharmacy,@admin,@ondoctor,@onnurse,@onpharmacy);
      DELETE FROM dbo.ActivityLog WHERE ActorUserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.Notification WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.DoctorProfile WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.NurseProfile WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.Pharmacy WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.ProfessionalApplication WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.CarePlusUserState WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.[User] WHERE UserID IN (SELECT id FROM @ids); COMMIT;""", **emails, **{k: onboard_emails.get(k, "") for k in ("ondoctor","onnurse","onpharmacy")})
