# CarePlus MVC

Run this project from Visual Studio or with `dotnet run --project CarePlus.Mvc.csproj`.
The development site is http://localhost:5000. Do not use the separate Python website
on port 8001 to test this MVC application. SQL Server is configured by
`ConnectionStrings:CarePlusDatabase` in appsettings.json (localhost/CarePlusSystemDB).
Python must be on PATH for scrypt verification and customer business rules; database
commands execute through the native SQL client in MVC. No account data is copied to SQLite.

## Project presentation

[Nabda project presentation](https://docs.google.com/document/d/1pHio70y1ETDmhIhGVt4yy0wIffvEN7SV/edit?usp=sharing)

## Customer cycle

Patient registration, login, logout, Remember me, profile updates, password recovery,
doctor schedules and booking requests, care requests, pharmacy requests and store
orders now use SQL Server. The current account is restored from a protected HttpOnly
cookie. The server rejects access to other users' records and role-specific pages.
Password changes invalidate previous MVC cookies. Provider decisions and actual
payment processing are separate from customer requests; submitting a request does
not mark it accepted or paid.

Baskets/favorites and checkout drafts persist per signed-in account in SQL. Guest
drafts use a server session. Checkout prices, stock, fees and booking conflicts are
validated by the server. Cancelling a pending store order releases its reserved stock.
Profile information is restored after navigation and refresh, including photo,
address, birth date and emergency contact. Public provider data is separate from
private customer records.

Startup adds CarePlusUserState, CarePlusUserProfile and CarePlusPasswordReset if
missing. Existing User/Role/provider/business records remain authoritative.

## Password recovery

The current development delivery is a private local outbox:
`Data/reset-links.local.txt` under the running output directory (usually
`bin/Debug/net10.0`). Links expire after 20 minutes and work once. They are not served
as public files. The default recovery base URL is http://localhost:5000; override
`RecoveryBaseUrl` for another development address. SMTP and real payment/AI providers
are not configured. The AI page remains an explicitly labelled demonstration.

## Validation

`dotnet build --no-restore` validates compilation. The explicit integration check
`python tests/check-user-cycle.py` uses a temporary Patient and removes its records.
Set CAREPLUS_TEST_URL to the isolated MVC instance URL (default 5011) and
CAREPLUS_TEST_OUTPUT to its output directory so the check can read its test reset
link. It covers registration, sessions, private record ownership, cart persistence,
server-side pricing, orders, booking conflicts, cancellations, profile fields,
logout and single-use recovery. It does not reset existing user passwords.
