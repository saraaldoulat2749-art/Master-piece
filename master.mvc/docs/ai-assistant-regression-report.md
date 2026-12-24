# Nabda AI assistant regression report

## Scope and findings

The existing MVC UI, actions, authentication, SQL schema, payment flows and medical safeguards were retained. Tests used uniquely marked fixtures in `CarePlusSystemDB_Test`; the test harness removed its own fixtures. No migrations or production database changes were made.

- Contextual ordinal actions previously needed a prior list or a manually supplied ID. The workspace now offers authorized, eligible records for selection when no matching list exists. Existing confirmation and status checks remain in force.
- Older notifications can lack a stored entity reference. Referenced records now resolve through role-aware routes and ownership checks, including invoice destinations. For legacy notifications with no reference, the user selects an authorized candidate. Deleted explicit references remain unavailable. The assistant marks opened notifications read and refreshes the count.
- Financial questions previously returned the full summary. Metric-specific replies now separate rates, recorded commission, estimated commission, successful payments and outstanding balances. Service-date estimates and payment-date ledger totals are labeled separately. A missing commission entry makes actual provider net unavailable. Cancelled, rejected and expired work no longer creates an outstanding obligation. Successful payments remain in the ledger.
- Nursing catalog entries have no general structured location or per-service pricing-type field. The assistant uses the nurse's recorded hourly price and known catalog/booking mappings, including hospital accompaniment, and labels unknown locations as unspecified.
- Pharmacy medicine sales before costs are not net profit. The database does not establish pharmacy acquisition costs or cash collected outside Nabda. The assistant does not present either as verified profit.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| Pending selection, ordinal actions and confirmation | PASS | Doctor, nurse and pharmacy API tests and browser selection/confirmation checks; SQL status and dashboard checked. |
| Notification routing, ownership and read state | PASS | Five-role API checks, legacy/deleted references and invoice targets; browser checks opened specific records. Patient's normal notification menu was verified separately. |
| Direct finance, date ranges and balances | PASS | Doctor/nurse/pharmacy/admin API checks against SQL and dashboard projections, including cancelled services and missing commission. Jordan date range and exact-count checks passed. |
| Nursing prices and locations | PASS | Nurse API and browser cycle checked catalog price and location, home/hospital filtering and schedule. |
| Arabic and access control | PASS | Role and ownership integration checks, Arabic responses, confirmation and provider-failure checks passed. |
| Patient chatbot notifications | FAIL | HTTP 503 in the test database because `AIUsageRequest` is absent. The test schema was left unchanged as requested. |
| Build and static checks | PASS | .NET build succeeded with zero warnings/errors; 140 offline checks and `npm run i18n:check` passed. Changed JavaScript syntax checks passed. |

Browser runs used local headless browsers and the test application. The last nurse run used the final build. Notification invoice browser checks ran on the preceding build; the final change only refined nursing location classification. Live MedGemma/Ollama generation was not verified. Provider failure was tested with an unavailable provider. Patient quota tests were skipped because the required test table is absent.

## Changed files

- `Services/AIService.Workspace.cs`, `Services/AIWorkspaceIntent.cs`, `Services/AIFinanceIntent.cs`
- `Services/AIActionExecutor.Workspace.cs`, `Services/AIActionExecutor.AdminAnalytics.cs`, `Services/FinancialProjectionService.cs`, `Services/AINurseIntent.cs`
- `Services/NabdaNotificationService.cs`, `Services/NabdaNotificationService.Legacy.cs`, `Controllers/UserCycleController.cs`
- `wwwroot/js/controllers/shared/assistant-widget.js`, `wwwroot/js/controllers/shared/notifications.js`, `wwwroot/i18n/ar/ai.json`, `wwwroot/i18n/en/ai.json`
- `tests/ai-doctor-cycle.py`, `tests/ai-doctor-cycle-browser.mjs`, `tests/ai-nurse-cycle.py`, `tests/ai-pharmacy-cycle.py`, `tests/ai-comprehensive-cycle.py`, `tests/HealthcareAgentChecks/Program.cs`
- `docs/ai-assistant-regression-report.md`

## Remaining limitations

Legacy notifications without references cannot be unambiguously matched to a single record. Explicit selection avoids guessing. Recorded commission can be absent; in that case actual provider net cannot be confirmed. No refund workflow was established from the existing payment statuses, so the assistant does not infer a refund from cancellation. The patient chatbot and quota integration tests require the existing AI usage schema in the test database. Live model behavior remains unverified.
