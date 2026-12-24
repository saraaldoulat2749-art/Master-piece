"""Exercise admin navigation with disposable test-database accounts."""
import json
import os
from pathlib import Path
import runpy
import subprocess

fixture = runpy.run_path(str(Path(__file__).with_name("ai-role-integration.py")))


def check_browser(base, marker, password, clients, own, other):
    sessions = {
        role: next(cookie.value for cookie in client.cookies if cookie.name == "CarePlus.Mvc.Session")
        for role, client in clients.items()
    }
    subprocess.run(
        ["node", str(fixture["ROOT"] / "tests/admin-navigation-browser.mjs")],
        cwd=fixture["ROOT"], check=True, timeout=180,
        env=dict(os.environ, PORTAL_POLISH_TEST=json.dumps(dict(base=base, sessions=sessions))),
    )


if __name__ == "__main__":
    fixture["main"](check_browser)
