"""Run the browser checks with a disposable patient in CarePlusSystemDB_Test only."""
import os
from pathlib import Path
import runpy
import socket
import subprocess
import sys
import time
import uuid

helpers = runpy.run_path(str(Path(__file__).with_name("contact-integration.py")))
root, sql, Client = helpers["ROOT"], helpers["sql"], helpers["Client"]
dll = root / (sys.argv[1] if len(sys.argv) > 1 else "bin/services-navbar-check/CarePlus.Mvc.dll")
if not dll.is_file():
    raise RuntimeError("Build the test host first")
sql("SELECT DB_NAME() AS databaseName")  # The SQL helper rejects every other database.
with socket.socket() as listener:
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
base = f"http://127.0.0.1:{port}"
env = dict(os.environ, ASPNETCORE_ENVIRONMENT="Testing", ASPNETCORE_URLS=base,
           ConnectionStrings__CarePlusDatabase=helpers["CONNECTION"], Smtp__Username=" ")
host = subprocess.Popen(["dotnet", str(dll)], cwd=root, env=env, stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
email = "services-nav-" + uuid.uuid4().hex + "@example.test"
password = uuid.uuid4().hex + "Aa1!"
try:
    client = Client(base)
    for _ in range(90):
        if host.poll() is not None:
            raise RuntimeError("Test host exited")
        try:
            if client.call("/api/auth/antiforgery")[0] == 200:
                break
        except OSError:
            pass
        time.sleep(1)
    else:
        raise RuntimeError("Test host did not start")
    client.ok("/api/auth/register", "POST", dict(name="Services navigation test", email=email,
              phone="0790000000", password=password, role="patient"))
    client.ok("/api/auth/login", "POST", dict(email=email, password=password))
    session = next(cookie.value for cookie in client.cookies if cookie.name == "CarePlus.Mvc.Session")
    subprocess.run(["node", str(root / "tests/services-navbar-browser.mjs"), base], cwd=root,
                   env=dict(os.environ, NABDA_TEST_SESSION=session), check=True, timeout=180)
finally:
    host.terminate()
    try:
        host.wait(timeout=15)
    except subprocess.TimeoutExpired:
        host.kill()
        host.wait()
    sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
      DECLARE @ids TABLE(id int);
      INSERT @ids SELECT UserID FROM dbo.[User] WHERE Email=@email;
      DELETE FROM dbo.Notification WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.CarePlusUserState WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.CarePlusUserProfile WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.CarePlusPasswordReset WHERE UserID IN (SELECT id FROM @ids);
      DELETE FROM dbo.[User] WHERE UserID IN (SELECT id FROM @ids);
      COMMIT;""", email=email)
