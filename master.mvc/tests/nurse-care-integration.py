"""Browser checks using disposable records in the isolated SQL test database."""
import json
import os
from pathlib import Path
import runpy
import subprocess

fixture = runpy.run_path(str(Path(__file__).with_name("ai-role-integration.py")))


def check_browser(base, marker, password, clients, own, other):
    sql = fixture["sql"]
    column = sql("SELECT COL_LENGTH('dbo.CareRequest','DetailsJson') length")[0]["length"]
    if column is None:
        raise RuntimeError("The isolated test database needs the existing CareRequest DetailsJson migration.")
    home = dict(contactName="Family contact", contactPhone="0791234567", contactEmail="family@example.test",
                city="Amman", area="Test area", schedule="Recurring weekly", shift="Daytime",
                tasks=["Meal preparation"], notes="Call before arrival")
    companion = dict(contactName="Companion contact", contactPhone="0797654321", contactEmail="companion@example.test",
                     city="Amman", pickupType="Another address", pickupAddress="Pickup address",
                     destination="Clinic address", destinationType="Medical clinic", tripOption="roundtrip",
                     waitAppointment="Yes", insideFacility="No", notes="Use the main entrance")
    sql("UPDATE dbo.CareRequest SET DetailsJson=@details WHERE CareRequestID=@id",
        details=json.dumps(home), id=own["care"])
    sql("""INSERT dbo.CareRequest(PatientUserID,CareServiceID,PreferredNurseID,VisitAddressSnapshot,
          ElderlyName,PreferredStartAt,DurationHours,QuotedTotal,Status,CreatedAt,DetailsJson)
          SELECT PatientUserID,(SELECT TOP 1 CareServiceID FROM dbo.CareService WHERE ServiceName='Companion Care Visit'),
          PreferredNurseID,'Pickup address','Companion recipient',DATEADD(day,1,PreferredStartAt),DurationHours,
          QuotedTotal,'Accepted',SYSUTCDATETIME(),@details
          FROM dbo.CareRequest WHERE CareRequestID=@id""", details=json.dumps(companion), id=own["care"])
    session = next(cookie.value for cookie in clients["nurse"].cookies if cookie.name == "CarePlus.Mvc.Session")
    subprocess.run(["node", str(fixture["ROOT"] / "tests/nurse-care-browser.mjs")],
                   cwd=fixture["ROOT"], check=True, timeout=180,
                   env=dict(os.environ, NURSE_CARE_TEST=json.dumps(dict(base=base, session=session))))


if __name__ == "__main__":
    fixture["main"](check_browser)
