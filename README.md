# Master-piece
https://www.figma.com/design/bSCWfmt4lfXQB8YMEK5nl8/Wireframe-Practice?node-id=43-1031&p=f&t=iJrpTRK5PTOv4QIi-0
https://www.figma.com/design/12FAAy8B1hfQCUFX2K96vC/CarePlus-%E2%80%94-Project-Screens?node-id=0-1&p=f&t=vO9OSLHoZ1iYElBo-0

## Project presentation

[Nabda project presentation](https://docs.google.com/document/d/1pHio70y1ETDmhIhGVt4yy0wIffvEN7SV/edit?usp=sharing)

Account registration, sign-in and sign-out use the local Python server and SQLite. Other application data remains page-only. See [data and storage](docs/data-storage.md) for current behavior and pending server integration.

## MVC structure

- `models/` holds page state, the data repository, and rules for bookings, pharmacies, licenses, and payments.
- `views/` holds HTML pages, stylesheets, and media. The home page is `views/Home/Master.html`.
- `controllers/` holds page scripts that handle user actions, call models, and update the views. It also contains shared navigation and UI controllers.

Serve the project root over HTTP so pages can load the shared navigation and footer. For example, run this command from the directory containing this README:

```sh
python server.py
```

Open [CarePlus](http://127.0.0.1:8000/views/Home/Master.html).

## Account service

Run `python server.py` from this directory and keep it running. The server serves both the website and `/api/auth` on port 8000. Create an account from Sign Up; no accounts are preloaded. Account records are stored in `api/careplus.sqlite3` (ignored by Git), passwords are hashed with scrypt, and sessions use HttpOnly cookies with a seven-day expiry. A static server or Live Server alone cannot provide authentication.

This is a local development server bound to 127.0.0.1. Production hosting needs HTTPS, login rate limiting and a production server. Professional accounts can sign in to their application pages, but verification submissions and other application collections are still page-only. Email recovery and profile edits are not connected to the account database.

Validate authentication with `python -m unittest discover -s tests -p test_auth_server.py`.

## Existing SQL Server database

The supplied CarePlusSystemDB SQL Server schema is supported directly. The ignored
`api/sqlserver.local.json` selects SQL Server; copy `api/sqlserver.example.json`
if needed. With this configuration the server reads dbo.[User], dbo.[Role], provider
profiles and professional applications from SQL Server, without copying accounts
into SQLite. Windows integrated authentication runs as the user starting Python.
Run `python sql_auth.py check` to check the connection, then `python server.py --port 8001`.
The server creates only its additional dbo.CarePlusWebSession table.

The supplied accounts use `DEMO_HASH_NOT_FOR_LOGIN`, not valid password hashes.
Set a password for an existing account locally (the input is hidden):

```
python sql_auth.py account-password --email kareem.majali@example.test
```

This updates that existing account's PasswordHash using scrypt. Repeat for the accounts
needed. No default password or password bypass is provided. Existing unsupported hash
formats require a password reset through this command. Roles are read from SQL Server;
public registration cannot grant Admin/Doctor/Nurse/Pharmacy access. New professional
registrations start as Patient with a Draft verification application. Admin, doctor,
nurse and pharmacy dashboard HTML access is also checked by the server.
Other business workflows and dashboard lists are not yet database-backed.

## Password recovery

Forgot password now creates a 20-minute, single-use recovery token for an active
SQL Server account. Only its hash is stored in dbo.CarePlusPasswordReset. Completing
recovery atomically updates the password and revokes all the account's sessions.
Requests and reset attempts are limited per IP/email. The HTTP response does not
reveal whether an email exists.

With no mail configuration, development recovery links are written to the ignored,
non-public `api/reset-links.local.txt`. Open the latest link for your email locally;
the site never returns the secret token in its API response. These example.test
accounts do not have real inboxes. Remove old local recovery links when finished.

To deliver email, create the ignored `api/smtp.local.json` with `host`, `port` (587),
`from`, `username`, and `password`. SMTP uses STARTTLS. Configure a deployed HTTPS
recovery URL before production use; the current links target the local server.

Run `python tests/check_recovery_sql.py` for an explicit SQL integration check. It
creates and removes its own temporary Patient account and does not reset existing
account passwords.
