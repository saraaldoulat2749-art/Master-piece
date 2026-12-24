"""Run the real checkout service with an explicitly isolated, in-process PayPal transport.

Only disposable CarePlusSystemDB_Test fixture accounts are accepted. No external
payment request is made. Verify the resulting records through the running app.
"""
import json
import os
from pathlib import Path
import runpy
import subprocess
import uuid

ROOT = Path(__file__).resolve().parents[1]
fixture = runpy.run_path(str(ROOT / "tests/ai-role-integration.py"))
sql = fixture["sql"]


def run(base, marker, password, clients, own, other):
    accounts = sql("SELECT UserID id,Email email FROM dbo.[User] WHERE Email IN (@a,@b)",
                   a=marker + "-patient@example.test", b=marker + "-patient2@example.test")
    ids = {a["email"]: a["id"] for a in accounts}
    user = ids[marker + "-patient@example.test"]
    other_user = ids[marker + "-patient2@example.test"]
    dll = ROOT / os.environ["AI_CHECK_DLL"]
    process = subprocess.run(["dotnet", str(dll), "--payment-workflow", str(user), str(other_user)],
                             text=True, capture_output=True, timeout=90)
    if process.returncode == 3:
        print("BLOCKED:", process.stderr.strip(), flush=True)
        raise SystemExit(2)
    if process.returncode:
        raise RuntimeError("Payment workflow failed: " + process.stderr[-1800:])
    result = json.loads(process.stdout.strip().splitlines()[-1])
    payment = sql("""SELECT p.Status status,p.Amount amount,p.PaidAt paidAt,p.AIUsageID usage,
        u.PaidAccessExpiresAt expires FROM dbo.Payment p JOIN dbo.AIUsage u ON u.AIUsageID=p.AIUsageID
        WHERE p.PaymentID=@id AND p.UserID=@user""", id=result["paymentId"], user=user)[0]
    assert payment["status"] == "Succeeded" and payment["paidAt"] and payment["usage"] == result["usageId"] and payment["expires"]
    invoice = clients["patient"].ok("/api/payments/paypal/invoices")["invoices"]
    assert any(i["paymentId"] == result["paymentId"] and i["serviceType"] == "ai" and
               float(i["amountJod"]) == float(payment["amount"]) for i in invoice)
    assert not any(i["paymentId"] == result["paymentId"] for i in
                   clients["patient2"].ok("/api/payments/paypal/invoices")["invoices"])
    assert clients["patient"].ok("/api/ai/usage")["hasPaidAccess"] is True
    total = sql("""SELECT COALESCE(SUM(Amount),0) n FROM dbo.Payment
        WHERE AIUsageID IS NOT NULL AND Status='Succeeded' AND PaidAt IS NOT NULL""")[0]["n"]
    assert float(clients["admin"].ok("/api/admin/dashboard")["aiRevenue"]) == float(total)
    assert float(clients["admin"].ok("/api/admin/revenue")["aiRevenue"]) == float(total)
    answer = clients["admin"].ok("/api/ai/widget-chat", "POST", dict(message="كم دخل الموقع من اشتراكات AI؟",
        language="ar", requestId=str(uuid.uuid4()), conversationKey=str(uuid.uuid4()), consent=True))
    assert f"{float(total):,.2f} د.أ" in answer["message"]
    assert sql("SELECT COUNT(*) n FROM dbo.Payment WHERE UserID=@user AND AIUsageID=@usage",
               user=user, usage=result["usageId"])[0]["n"] == 1
    print("PASS real checkout service with test transport, SQL payment and subscription, invoice, admin dashboard and AI revenue; ownership and replay")


if __name__ == "__main__":
    fixture["main"](extra_checks=run)
