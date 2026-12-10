# Data and storage

The website now uses the existing SQL Server CarePlusSystemDB when
`api/sqlserver.local.json` is present. Accounts and roles are read directly from
`dbo.[User]` and `dbo.[Role]`, with provider IDs and verification status from the
related tables. Registration writes to SQL Server. Passwords set through the local
`sql_auth.py account-password` command use scrypt. The supplied SQL seed has
`DEMO_HASH_NOT_FOR_LOGIN` placeholders, which cannot authenticate.

Sessions use HttpOnly cookies and the additional `dbo.CarePlusWebSession` table.
No passwords or session tokens are saved in browser storage. The server checks
access to role-specific dashboard HTML. The current account and its pharmacy
profile are restored into page memory on navigation.

Other collections, dashboard lists, profile edits, verification submissions,
bookings and payments are not yet connected to database operations.
Existing records in those SQL tables have not been imported into page memory.
No JoPACC integration is configured.

Without SQL Server configuration the previous local SQLite account adapter is
available for development. Do not use a static file server for authentication.

Password recovery uses dbo.CarePlusPasswordReset and revokes account sessions.
Development links are delivered to the private api/reset-links.local.txt file;
SMTP delivery is available through api/smtp.local.json.
