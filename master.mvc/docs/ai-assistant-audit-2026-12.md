# Nabda AI assistant audit

## Scope and root causes

The existing ASP.NET Core assistant, MedGemma/Ollama integration, action registry, executor, confirmation service, conversation state, notification service and dashboard financial projections remain in use. No separate assistant or database schema was introduced.

* The admin workspace often interpreted counts, rankings and comparisons as ordinary lists. Some queries used a displayed page of records in place of a database aggregate. A typed read plan now selects a supported metric and operation, with server-side filters and aggregates.
* Period-only follow-ups previously lost the metric. The read plan carries the previous metric into a new period and compares counts across periods. Stock and subscription history cannot be reconstructed from current rows, so historical requests now explain the limitation.
* Payment collection dates and service dates were mixed for doctor finance. Collections and recorded commission now use the payment timestamp; service values and balances retain their service-date semantics. Configured commission rules remain in the shared financial projection.
* Model-suggested workspace sections could bypass the user's filters. The existing read-only classifier now goes back through the validated intent parser. Mutations still require explicit confirmation and server-side role and ownership validation.
* Quick actions were shared across roles. They now use role-specific labels and commands in the existing widget. The displayed user message uses the translated label.
* Some unsupported requests implied features that have no existing workflow or records. Clinic nursing booking and doctor reviews now state the limitation. Home nursing lists the actual home service.

## Changes by role

* **Patient** — Existing specialty, availability, booking, cancellation, nursing and pharmacy workflows are exercised with SQL-backed fixtures. Nearby search keeps the selected medication and applies the requested location. Medical responses retain the safety checks. The patient chat endpoint remains blocked for quota-dependent requests in the test database.
* **Doctor** — Appointment date ranges, contextual acceptance and rejection, working hours and financial summaries use the existing services. Collections and recorded commission are filtered by payment date, including deposits for future appointments.
* **Nurse** — Home visit addresses and map links are scoped to the nurse's requests. Service prices remain distinct from earnings, and contextual status changes require confirmation. Existing schedules and financial projections are reused.
* **Pharmacy** — Inventory, zero/low stock, eligible sales, order status, delivery location and earnings use the pharmacy's existing records and transitions. Quantity questions are interpreted in role context.
* **Admin** — Counts, missing documents, bookings created in a period, product sales, service demand, current stock, contact summaries and active subscriptions use database queries. Financial comparisons use the existing ledger projection and show undefined percentage changes when the baseline is zero.
* **All roles** — Existing notification ownership and read operations remain in use. The widget shows role-specific quick actions and translated labels without changing its layout.

## Verification

All SQL writes in the integration suites were confined to uniquely marked fixtures in `CarePlusSystemDB_Test`; the test helper checks the database name. No migration, production write, or Git operation was performed. Browser checks used local headless Chromium and the MVC application. The integration host deliberately points Ollama at an unavailable endpoint to verify failure handling. Separate synthetic medical checks used the locally installed `medgemma1.5:4b` through Ollama.

| Area | Expected and observed | Result |
| --- | --- | --- |
| Admin counts | User, doctor, nurse and pharmacy counts matched SQL, including Arabic and English variations. | PASS |
| Admin applications | Pending applications and missing required documents were identified. | PASS |
| Admin dates and rankings | Jordan-local booking creation counts, eligible item sales, service demand and zero-stock filters matched SQL. | PASS |
| Admin finance and contacts | Monthly commission comparison, contact summary and active subscription count matched SQL. | PASS |
| Context | A previous-month follow-up used the preceding metric. Doctor, nurse and pharmacy ordinal actions used confirmation and persisted to SQL. | PASS |
| Doctor | Date counts, schedule and payment-date collections matched SQL. Acceptance/rejection were reflected in the dashboard. | PASS |
| Nurse | Owned visit address/map, service prices, schedule, status changes and finance were checked against SQL and dashboard data. | PASS |
| Pharmacy | Inventory versus dosage, stock, new orders, delivery location, sales, financial ledger and confirmed transitions were checked. | PASS |
| Notifications | Ownership and persisted read state were verified for all five roles. Professional/admin chat cards and the patient notification menu opened the associated MVC records in the browser. | PASS |
| Role quick actions | Labels were checked in the browser for all roles. Doctor, nurse, pharmacy and admin buttons were clicked and their API responses checked. | PASS |
| Patient workflows | SQL-backed C# service checks passed for ENT, doctor selection and slots, booking/cancellation, home nursing, medicine/nearby pharmacy search, navigation, diabetes and emergency safety. Browser GPS and Arabic city filtering passed. | PASS, service and specified browser checks |
| Patient chatbot notifications | The authenticated chat request returned HTTP 503. The test database lacks `dbo.AIUsageRequest`, required by the existing quota reservation. | FAIL |
| Full patient browser conversation | Doctor search, first-doctor follow-up, cancellation list, nursing, nearby pharmacy, diabetes and home navigation returned HTTP 503 before an action. Medication lookup returned HTTP 200. Separate SQL-backed service checks passed for these workflows. | FAIL for quota-dependent chat |
| Authorization and provider failure | Role isolation, confirmation replay protection and unavailable-provider handling were exercised by the role integration suite. | PASS; patient quota checks skipped |
| Live medical | Local MedGemma/Ollama checks for English and Arabic dehydration and Arabic diabetes returned safe non-fallback-failure responses. | PASS |
| Build and static checks | .NET build completed with 0 warnings and 0 errors. 139 offline checks, i18n key parity across 15 namespaces and JavaScript syntax checks passed. | PASS |

### Test runs

* `ai-comprehensive-cycle.py` — PASS. Compared admin counts, applications, date ranges, rankings, zero stock, ledger amounts, contact summaries, subscriptions and contextual comparisons with SQL. Cross-role analytics was denied.
* `ai-doctor-cycle.py` — FAIL overall because patient chat returned 503. Doctor, nurse, pharmacy and admin browser actions and notification navigation passed. Patient notification navigation through the existing menu passed.
* `ai-nurse-cycle.py` and `ai-pharmacy-cycle.py` — PASS. Browser and API checks covered scoped records, actions, notifications and the respective role queries.
* `ai-arabic-workflows.py` — PASS for 27 SQL-backed workflow checks and browser pharmacy-location checks. Its optional full patient browser run failed on the quota-dependent requests listed above.
* `ai-role-integration.py` — PASS for 89 checks covering role isolation, ownership, confirmation replay, navigation and simulated provider failure. Patient quota checks were skipped because the schema is absent.
* Local Ollama medical checks — PASS for the tested English and Arabic questions. These checks do not establish coverage of every medical question or dialect.

## Limitations

* The patient quota-dependent chat endpoint cannot complete on the current test database until the existing `database/AI-Paid-Usage.sql` schema is applied there. The user previously declined that test migration. The quota was not bypassed. Patient chat-card notifications and quota-dependent browser flows therefore cannot be verified end to end.
* The existing care service supports home nursing and hospital companionship; clinic nursing is not a supported booking workflow. No doctor-rating/review record workflow was found, so the assistant reports that reviews are unavailable.
* Browser tests cover the listed role actions and navigation. Free-form model interpretation is not guaranteed for every dialect or phrasing. The deterministic parser and existing read-only model fallback reject unsupported actions.

## Changed files

* `Services/AIQuerySemantics.cs`
* `Services/AIWorkspaceDates.cs`
* `Services/AIWorkspaceIntent.cs`
* `Services/AIActionExecutor.AdminAnalytics.cs`
* `Services/AIActionExecutor.Workspace.cs`
* `Services/FinancialProjectionService.cs`
* `Services/ProfessionalVerificationService.cs`
* `Services/AIConversationIntent.cs`
* `Services/AIService.Conversation.cs`
* `Services/AIService.Workspace.cs`
* `wwwroot/js/controllers/shared/assistant-widget.js`
* `wwwroot/js/controllers/shared/backend-client.js`
* `wwwroot/i18n/en/ai.json`
* `wwwroot/i18n/ar/ai.json`
* `tests/HealthcareAgentChecks/Program.cs`
* `tests/ai-comprehensive-cycle.py`
* `tests/ai-doctor-cycle.py`
* `tests/ai-doctor-cycle-browser.mjs`
* `tests/ai-pharmacy-cycle.py`
* `docs/ai-assistant-audit-2026-12.md`
