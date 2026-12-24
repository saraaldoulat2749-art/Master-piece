"""Exercise expired AI access and navigation against the isolated SQL test database."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import runpy
import subprocess
import sys
import uuid

ROOT = Path(__file__).resolve().parents[1]
fixture = runpy.run_path(str(ROOT / "tests/ai-role-integration.py"))
sql = fixture["sql"]


def run(base, marker, password, clients, own, other):
    patient = marker + "-patient@example.test"
    sql("""SET XACT_ABORT ON; BEGIN TRANSACTION;
      DECLARE @id int=(SELECT UserID FROM dbo.[User] WHERE Email=@patient);
      IF EXISTS(SELECT 1 FROM dbo.AIUsage WHERE UserID=@id)
        UPDATE dbo.AIUsage SET FreeSendsUsed=3,PaidAccessExpiresAt=DATEADD(day,-1,SYSUTCDATETIME()),
          UpdatedAt=SYSUTCDATETIME() WHERE UserID=@id;
      ELSE INSERT dbo.AIUsage(UserID,FreeSendsUsed,PaidAccessExpiresAt,UpdatedAt)
        VALUES(@id,3,DATEADD(day,-1,SYSUTCDATETIME()),SYSUTCDATETIME());
      COMMIT;""", patient=patient)
    client = clients["patient"]
    usage = client.ok("/api/ai/usage")
    assert usage["freeRemaining"] == 0 and not usage["hasPaidAccess"] and usage["paidAccessExpiresAt"]
    print("PASS expired access snapshot", flush=True)
    key = str(uuid.uuid4())
    for message in ("وين بلاقي بنادول؟", "شو موعدي القادم؟", "شو أعراض السكري؟"):
        status, _ = client.call("/api/ai/widget-chat", "POST", dict(message=message, language="ar",
            requestId=str(uuid.uuid4()), conversationKey=key, consent=True))
        assert status == 402, (message, status)
        print("PASS expired chat denied: " + message, flush=True)
    emergency = client.ok("/api/ai/widget-chat", "POST", dict(message="عندي ألم صدر شديد", language="ar",
        requestId=str(uuid.uuid4()), conversationKey=key, consent=True))
    assert emergency["category"] == "Medical"
    print("PASS emergency guidance remains available", flush=True)
    # Concurrent idempotent updates exercise the same SQL upsert as navigation.
    def save(i):
        return client.call("/api/user/state", "POST", dict(key="careplusCartRegression", value=str(i)))[0]
    with ThreadPoolExecutor(max_workers=6) as pool:
        statuses = list(pool.map(save, range(6)))
    assert statuses == [200] * 6, statuses
    state = client.ok("/api/user/state")
    assert state["careplusCartRegression"] in {str(i) for i in range(6)}
    print("PASS concurrent state saves persisted", flush=True)
    browser = subprocess.run(["node", str(ROOT / "tests/ai-access-navigation-browser.mjs"),
        base, patient, password], cwd=ROOT, timeout=120)
    assert browser.returncode == 0, "Browser regression failed"


fixture["main"](run)
print("PASS access and navigation regression", flush=True)
