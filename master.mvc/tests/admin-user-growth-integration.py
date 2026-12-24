"""Verify the admin account-growth chart against the disposable test database."""
import json
import os
from pathlib import Path
import runpy
import subprocess

fixture = runpy.run_path(str(Path(__file__).with_name("ai-role-integration.py")))


def check_browser(base, marker, password, clients, own, other):
    emails = [f"{marker}-{role}@example.test" for role in ("patient", "doctor", "nurse")]
    fixture["sql"]("""UPDATE u SET CreatedAt=DATEADD(hour,12,CAST(DATEFROMPARTS(
        YEAR(DATEADD(month,-v.n,DATEADD(hour,3,SYSUTCDATETIME()))),
        MONTH(DATEADD(month,-v.n,DATEADD(hour,3,SYSUTCDATETIME()))),15) AS datetime2))
      FROM dbo.[User] u JOIN (VALUES (@a,0),(@b,1),(@c,2)) v(email,n) ON v.email=u.Email""",
      a=emails[0], b=emails[1], c=emails[2])
    dates = fixture["sql"]("""SELECT Email email, CONVERT(varchar(33),CreatedAt,126)+'Z' date
      FROM dbo.[User] WHERE Email IN (@a,@b,@c)""", a=emails[0], b=emails[1], c=emails[2])
    totals = fixture["sql"]("""SELECT CONVERT(varchar(7),DATEADD(hour,3,u.CreatedAt),126) month, COUNT(*) total
      FROM dbo.[User] u LEFT JOIN dbo.CarePlusUserProfile p ON p.UserID=u.UserID
      WHERE COALESCE(JSON_VALUE(p.Details,'$.archived'),'false') <> 'true'
        AND NULLIF(JSON_VALUE(p.Details,'$.archivedAt'),'') IS NULL
      GROUP BY CONVERT(varchar(7),DATEADD(hour,3,u.CreatedAt),126)""")
    sessions = {role: next(cookie.value for cookie in client.cookies if cookie.name == "CarePlus.Mvc.Session")
                for role, client in clients.items()}
    payload = dict(base=base, sessions=sessions,
                   dates={row["email"]: row["date"] for row in dates},
                   counts={row["month"]: row["total"] for row in totals if row["month"]})
    subprocess.run(["node", str(fixture["ROOT"] / "tests/admin-user-growth-browser.mjs")],
                   cwd=fixture["ROOT"], check=True, timeout=120,
                   env=dict(os.environ, ADMIN_GROWTH_TEST=json.dumps(payload)))


if __name__ == "__main__":
    fixture["main"](check_browser)
