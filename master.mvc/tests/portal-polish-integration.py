"""Run portal presentation checks using disposable CarePlusSystemDB_Test fixtures."""
import json
import os
from pathlib import Path
import runpy
import subprocess

fixture = runpy.run_path(str(Path(__file__).with_name("ai-role-integration.py")))


def check_browser(base, marker, password, clients, own, other):
    fixture["sql"]("""UPDATE c SET Status='Accepted' FROM dbo.CareRequest c
      JOIN dbo.[User] u ON u.UserID=c.PatientUserID WHERE c.CareRequestID=@id AND u.Email=@email""",
      id=own["care"], email=marker + "-patient@example.test")
    sessions = {
        role: next(cookie.value for cookie in client.cookies if cookie.name == "CarePlus.Mvc.Session")
        for role, client in clients.items()
    }
    subprocess.run(
        ["node", str(fixture["ROOT"] / "tests/portal-polish-browser.mjs")],
        cwd=fixture["ROOT"], check=True, timeout=180,
        env=dict(os.environ, PORTAL_POLISH_TEST=json.dumps(dict(base=base, sessions=sessions))),
    )


if __name__ == "__main__":
    fixture["main"](check_browser)
