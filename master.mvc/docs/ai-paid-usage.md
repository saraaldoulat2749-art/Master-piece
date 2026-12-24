# Nabda AI paid usage

AI chat and direct AI action API calls require an authenticated user. SQL Server stores one `AIUsage` row per user and an idempotent request ledger. A serialized reservation prevents concurrent requests from using more than the remaining free capacity. Successful responses increment the counter; failed model/service requests release the reservation without incrementing it. Duplicate request identifiers return the original response.

The server exposes configured plans through `GET /api/ai/usage`. No subscription plan price or duration is enabled by default. Configure a plan only after its price and term have been approved, for example through .NET User Secrets:

```powershell
dotnet user-secrets set "PayPal:AIPlans:plan-key:PriceJod" "<approved JOD price>"
dotnet user-secrets set "PayPal:AIPlans:plan-key:DurationDays" "<approved duration in days>"
```

PayPal checkout reads the plan from server configuration. The payment record stores the configured amount, plan key, and duration. The server grants access only after PayPal returns a completed capture matching the server's USD amount and payment reference.

Apply [AI-Paid-Usage.sql](../database/AI-Paid-Usage.sql) only to `CarePlusSystemDB_Test`; it contains a database-name guard and will refuse other databases. Build the application with `dotnet build CarePlus.Mvc.csproj`. The focused checks are in `tests/AIPaidUsageChecks`; request concurrency and SQL/payment integration checks require the test SQL Server to be reachable.
