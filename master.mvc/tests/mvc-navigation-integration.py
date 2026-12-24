"""Exercise MVC page routes, authorization and legacy redirects against the test DB only.

Build with -p:UseAppHost=false -p:OutputPath=bin/mvc-routing-verification/ first.
The test creates and removes only its own randomly named accounts.
"""
import http.cookiejar
import json
import os
from pathlib import Path
import runpy
import socket
import subprocess
import time
import urllib.error
import urllib.request
import uuid
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, quote

helpers = runpy.run_path(str(Path(__file__).with_name("contact-integration.py")))
ROOT, sql, Client = helpers["ROOT"], helpers["sql"], helpers["Client"]
pages = json.loads((ROOT / "Routing/page-routes.json").read_text(encoding="utf-8"))
marker = "mvc-routes-" + uuid.uuid4().hex
roles = ("patient", "doctor", "nurse", "pharmacy", "admin")
emails = {role: f"{marker}-{role}@example.test" for role in roles}
password = uuid.uuid4().hex + "Aa1!"
checks = 0

def check(condition, detail):
    global checks
    if not condition:
        raise AssertionError(detail)
    checks += 1

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def get(base, path, client=None):
    handlers = [urllib.request.ProxyHandler({}), NoRedirect()]
    if client:
        handlers.append(urllib.request.HTTPCookieProcessor(client.cookies))
    opener = urllib.request.build_opener(*handlers)
    request = urllib.request.Request(base + quote(path, safe="/:?&=%+#,;@"))
    try:
        response = opener.open(request, timeout=35)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.headers, response.read().decode("utf-8", errors="replace")

class PageMarkup(HTMLParser):
    def __init__(self):
        super().__init__()
        self.base = None
        self.links = []
        self.assets = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "base" and a.get("href"):
            self.base = a["href"]
        if tag == "a" and a.get("href"):
            self.links.append(a["href"])
        if tag == "script":
            for key in ("src", "data-src"):
                if a.get(key):
                    self.assets.append(a[key])
        if tag == "link" and a.get("rel") == "stylesheet" and a.get("href"):
            self.assets.append(a["href"])

def main():
    dll = ROOT / "bin/mvc-routing-verification/CarePlus.Mvc.dll"
    if not dll.exists():
        raise RuntimeError("Build the verification output first")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    env = dict(os.environ, ASPNETCORE_ENVIRONMENT="Testing", ASPNETCORE_URLS=base,
               ConnectionStrings__CarePlusDatabase=helpers["CONNECTION"], Smtp__Username=" ")
    process = subprocess.Popen(["dotnet", str(dll)], cwd=ROOT, env=env, stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    clients = {}
    try:
        for _ in range(90):
            if process.poll() is not None:
                raise RuntimeError("Test host exited")
            try:
                if get(base, "/Home/Index")[0] == 200:
                    break
            except OSError:
                pass
            time.sleep(1)
        else:
            raise RuntimeError("Test host did not start")
        patient = Client(base)
        patient.ok("/api/auth/register", "POST", dict(name="MVC navigation test", email=emails["patient"],
                   phone="0790000000", password=password, role="patient"))
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          INSERT dbo.[User](RoleID,FullName,Email,PasswordHash,Phone,IsActive)
          SELECT r.RoleID,@marker+' '+r.RoleName,
                 @marker+'-'+LOWER(r.RoleName)+'@example.test',u.PasswordHash,'0790000000',1
          FROM dbo.[Role] r CROSS JOIN dbo.[User] u
          WHERE u.Email=@patient AND r.RoleName IN ('Doctor','Nurse','Pharmacy','Admin');
          INSERT dbo.ProfessionalApplication(UserID,RequestedRoleID,Status,LicenseNumber,LicenseExpiresAt,CreatedAt)
          SELECT UserID,RoleID,'Approved','MVC-TEST',DATEADD(year,1,CAST(SYSUTCDATETIME() AS date)),SYSUTCDATETIME()
          FROM dbo.[User] WHERE Email IN (@doctor,@nurse,@pharmacy);
          INSERT dbo.DoctorProfile(UserID,SpecialtyID,ClinicName,ClinicAddress,ConsultationFee,IsAvailable)
          SELECT UserID,(SELECT MIN(SpecialtyID) FROM dbo.Specialty),'MVC test clinic','MVC test address',30,1
          FROM dbo.[User] WHERE Email=@doctor;
          INSERT dbo.NurseProfile(UserID,ServiceArea,HourlyRate,IsAvailable)
          SELECT UserID,'Amman',12,1 FROM dbo.[User] WHERE Email=@nurse;
          INSERT dbo.Pharmacy(UserID,PharmacyName,AddressText,IsOpen,IsActive)
          SELECT UserID,'MVC test pharmacy','MVC test address',1,1 FROM dbo.[User] WHERE Email=@pharmacy;
          COMMIT;""", marker=marker, **emails)
        for role in roles:
            client = Client(base)
            client.ok("/api/auth/login", "POST", dict(email=emails[role], password=password))
            clients[role] = client
        bootstrap_status = {}
        for role, client in clients.items():
            status, _ = client.call("/api/user/bootstrap")
            bootstrap_status[role] = status
            print(f"Bootstrap {role}: HTTP {status}", flush=True)
        guest = Client(base)
        expected = {"public": set(roles), "authenticated": set(roles), "user": {"patient"},
                    "doctor": {"doctor"}, "nurse": {"nurse"}, "admin": {"admin"},
                    "pharmacyOrAdmin": {"pharmacy", "admin"}}
        assets = set()
        for page in (pages if os.environ.get("MVC_BROWSER_ONLY") != "1" else []):
            url, access = page["url"], page["access"]
            for role, client in [("guest", guest), *clients.items()]:
                status, headers, body = get(base, url, client)
                if access == "public" or role in expected[access]:
                    check(status == 200 and "<html" in body.lower(), (role, url, status))
                    if role == "guest" or role in expected[access] and role == next(iter(sorted(expected[access]))):
                        markup = PageMarkup()
                        markup.feed(body)
                        for link in markup.links:
                            check(not urlsplit(link).path.lower().endswith(".html"), (url, "legacy link", link))
                        document_base = urljoin(base + url, markup.base or "")
                        for asset in markup.assets:
                            resolved = urlsplit(urljoin(document_base, asset))
                            if resolved.netloc == urlsplit(base).netloc:
                                assets.add(resolved.path + ("?" + resolved.query if resolved.query else ""))
                elif role == "guest":
                    check(status == 302 and "/Auth/Login?returnTo=" in headers.get("Location", ""),
                          (role, url, status, headers.get("Location")))
                else:
                    check(status == 403, (role, url, status))
            for legacy in page["legacy"]:
                status, headers, _ = get(base, legacy + "?probe=1")
                check(status == 302 and headers.get("Location") == url + "?probe=1",
                      ("legacy", legacy, status, headers.get("Location")))
        for asset in sorted(assets):
            status, _, _ = get(base, asset)
            check(status == 200, ("asset", asset, status))
        check(get(base, "/")[0] == 200, "home root")
        check(get(base, "/Payment/paypal-return.html")[0] == 200, "PayPal callback remains static")
        check(get(base, "/api/auth/antiforgery")[0] == 200, "API endpoint remains available")
        if os.environ.get("MVC_BROWSER_ONLY") != "1":
            print(f"PASS: {len(pages)} MVC pages, {len(roles)} roles, {len(assets)} assets, {checks} checks")
        if os.environ.get("MVC_BROWSER_TEST") == "1":
            cookies = {role: next(c.value for c in client.cookies if c.name == "CarePlus.Mvc.Session")
                       for role, client in clients.items()}
            mock_bootstrap = os.environ.get("MVC_BROWSER_MOCK_BOOTSTRAP") == "1"
            accounts = {role: client.ok("/api/auth/me")["account"] for role, client in clients.items()} if mock_bootstrap else {}
            if mock_bootstrap:
                print("Browser test uses synthetic bootstrap data; real bootstrap statuses are reported above.", flush=True)
            subprocess.run(["node", str(ROOT / "tests/mvc-navigation-browser.mjs")],
                input=json.dumps(dict(base=base, cookies=cookies, mockBootstrap=mock_bootstrap, accounts=accounts)), text=True, encoding="utf-8",
                cwd=ROOT, check=True, timeout=180)
    finally:
        process.terminate()
        try:
            process.wait(timeout=15)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        # The helper refuses any database except CarePlusSystemDB_Test.
        sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
          DECLARE @ids TABLE(id int);
          INSERT @ids SELECT UserID FROM dbo.[User] WHERE Email IN (@patient,@doctor,@nurse,@pharmacy,@admin);
          DELETE FROM dbo.Notification WHERE UserID IN (SELECT id FROM @ids);
          DELETE FROM dbo.DoctorProfile WHERE UserID IN (SELECT id FROM @ids);
          DELETE FROM dbo.NurseProfile WHERE UserID IN (SELECT id FROM @ids);
          DELETE FROM dbo.Pharmacy WHERE UserID IN (SELECT id FROM @ids);
          DELETE FROM dbo.ProfessionalApplication WHERE UserID IN (SELECT id FROM @ids);
          DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT id FROM @ids);
          DELETE FROM dbo.CarePlusUserState WHERE UserID IN (SELECT id FROM @ids);
          DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN (SELECT id FROM @ids);
          DELETE FROM dbo.[User] WHERE UserID IN (SELECT id FROM @ids);
          COMMIT;""", **emails)

if __name__ == "__main__":
    main()
