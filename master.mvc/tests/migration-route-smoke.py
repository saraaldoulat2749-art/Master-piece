"""Non-browser route smoke test for every original CarePlus HTML page.

Run with CAREPLUS_TEST_URL=http://127.0.0.1:PORT.  Authentication redirects and
role-forbidden responses are expected for protected pages; missing/server-error routes fail.
"""
from __future__ import annotations

import os
import sys
import urllib.error
import urllib.request


ROUTES = [
    "/Admin/AIServices/index.html", "/Admin/Appointments/index.html", "/Admin/CareRequests/index.html",
    "/Admin/Commissions/index.html", "/Admin/Doctors/index.html", "/Admin/index.html", "/Admin/Nurses/index.html",
    "/Admin/Orders/index.html", "/Admin/Pharmacies/index.html", "/Admin/Pharmacies/profile.html",
    "/Admin/Products/index.html", "/Admin/Revenue/index.html", "/Admin/Users/index.html", "/AI/index.html",
    "/Book/index.html", "/Book/Payment/index.html", "/Book/Review/index.html", "/Book/Success/index.html",
    "/Book/Time/index.html", "/Doctor/index.html", "/DoctorVerification/index.html", "/elederly/home-care.html",
    "/elederly/hospital-companion.html", "/elederly/index.html", "/Footer/index.html", "/Home/Master.html",
    "/log%20in/change-password.html", "/log%20in/forgot-password.html", "/log%20in/login.html",
    "/log%20in/register.html", "/Nav/index.html", "/Nurse/index.html", "/NurseVerification/index.html",
    "/Payment/index.html", "/Pharmacy/add-medicine.html", "/Pharmacy/dashboard.html", "/Pharmacy/index.html",
    "/Pharmacy/manage-order.html", "/Pharmacy/order-confirmed.html", "/Pharmacy/order.html", "/Pharmacy/orders.html",
    "/Pharmacy/payment.html", "/Pharmacy/profile.html", "/Pharmacy/results.html", "/PharmacyVerification/index.html",
    "/Profile/index.html", "/Profile/payment.html", "/services/details/ai.html", "/services/details/appointments.html",
    "/services/details/elderly.html", "/services/details/medicine.html", "/services/details/store.html", "/services/index.html",
    "/shared/notifications.html", "/Store/Basket/checkout.html", "/Store/Basket/confirmation.html", "/Store/index.html",
]


def status_for(url: str) -> int:
    opener = urllib.request.build_opener(urllib.request.HTTPRedirectHandler())
    try:
        with opener.open(url, timeout=10) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code


base = os.environ.get("CAREPLUS_TEST_URL", "http://127.0.0.1:5089").rstrip("/")
failed: list[tuple[str, int]] = []
for route in ROUTES:
    status = status_for(base + route)
    if status in (404, 500):
        failed.append((route, status))

if failed:
    for route, status in failed:
        print(f"FAIL {status} {route}")
    sys.exit(1)

print(f"PASS: {len(ROUTES)} original-page routes resolved without 404/500")
