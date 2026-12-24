# Nabda AI assistant regression report

## Outcome

The targeted changes preserve the existing chatbot, model integration, routes and payment flows. The web project builds successfully. Most tested workflows pass against `CarePlusSystemDB_Test`. Two missing test-schema elements prevent full end-to-end verification of patient chat and AI checkout. No schema changes were applied.

## Findings and changes

| Area | Cause found | Change |
| --- | --- | --- |
| Patient doctor search | Follow-ups could lose the displayed specialty and fees, and date selection could be mistaken for a new search. | Retain the displayed doctor IDs, fees and specialty, compare the actual fees, and query the selected doctor's slots for the requested Jordan date. |
| Patient appointments | Ordinal cancellation and rescheduling could refer to a newly queried list instead of the one shown. | Resolve the displayed record, recheck eligibility and ownership, and require confirmation. When no list exists, show eligible choices. |
| Patient nursing | Service and location language could be interpreted as a doctor request. The existing booking service supports home visits and hospital accompaniment. | Keep the care workflow through follow-ups. Clinic nursing cannot be booked through the current service and is reported as unavailable. |
| Nearby pharmacies | Location requests lacked sufficient freshness and accuracy checks, and a city or coordinates could produce misleading results. | Validate fresh browser coordinates, sort by actual distance, enforce the radius, reject contradictory pharmacy coordinates, and offer manual area search. Pharmacies without coordinates are not assigned a distance. |
| Store and cart | Product searches and contextual cart operations could be confused with medical questions or lose the selected item. | Search the catalog and use existing cart actions and totals, with confirmation for changes. |
| Doctor and nurse actions | A rejection reason could be routed as a new question, and a missing prior list left ordinal actions without a safe target. | Preserve the selected record and reason, show pending choices when necessary, and revalidate before confirmed execution. |
| Provider finances | Service dates, payment dates and projected earnings were mixed. Pharmacy item totals could differ from the order total used by the profile. | Share the profile projection, separate collected payments and recorded commissions, use Jordan date bounds, and exclude cancelled or reversed services from earnings. Return the requested metric directly. |
| Pharmacy | Inventory, sales and order counts could be interpreted as one another. | Separate medication counts, minimum available price, pending orders, item sales and inventory filters. Retain ownership and confirmation checks. |
| Admin | Commission-only reporting omitted direct store and AI payments. Sales rankings and contact requests needed separate filters and grouping. | Share the platform revenue calculation with the dashboard, aggregate eligible order items, filter contact messages, and prepare an unsent draft for the selected complaint. |
| Notifications | Record navigation could land on a listing or fail to focus the referenced item. Legacy notices may lack a usable record ID. | Reuse the existing authorized notification resolver, open the relevant dashboard record, persist read state and refresh the count. Ask for a choice when a legacy reference cannot identify one record. |
| UI and Arabic | Button hover styles could reduce contrast and notification controls could use browser defaults. | Apply the existing widget button styles with readable hover, focus, active and disabled states. Localize the added labels and keep operational answers free of medical disclaimers. |

## Verification

| Scenario | Result | Observed evidence |
| --- | --- | --- |
| Patient doctor comparison, booking, cancellation | PASS at service and test SQL level | Actual doctor fees and slots, confirmed booking and cancellation, and persisted changes were checked. Patient chatbot requests remain blocked as described below. |
| Patient home and hospital care | PASS at service and test SQL level | Existing service selection and request persistence checked. Clinic booking has no supported backend workflow. |
| Patient pharmacy location | PASS | Controlled Irbid and Amman coordinates reached the real API from browser tests. Radius, city separation, stale coordinates and missing coordinate handling were checked. |
| Patient store and cart | PASS at service and test SQL level | Catalog search, cart totals and confirmed cart mutations were checked against test records. |
| Doctor context and earnings | PASS | Selection, rejection reasons, confirmation, schedule and financial metrics were checked against SQL and profile projections. |
| Nurse requests and finances | PASS | Hospital and home filters, rejection, prices, location and financial projections were checked against SQL. Browser role and notification checks passed. |
| Pharmacy inventory, orders and sales | PASS | Count, minimum price, pending orders, confirmed transitions, delivery, sales and profile commission checks passed. The completed-order fixture included a delivery fee to test the profile total. |
| Admin reporting and contacts | PASS | SQL-backed counts, stock, sales rankings, date ranges, direct financial answers, complaint drafts, and dashboard totals were checked. Draft creation did not send a reply. |
| Notification navigation and read state | PASS with a patient-chat limitation | Authorized record and invoice destinations, foreign-record denial, persistent read status and legacy/deleted references were checked. Browser notification-menu navigation passed for all five roles. Chatbot notification cards passed for the four professional roles. |
| Confirmation and button contrast | PASS | Browser checks exercised confirmation selection, hover, focus and disabled text contrast. Active-state colors are defined in CSS and were not separately measured in the browser. |
| Arabic, authorization and safety | PASS for executed checks | Arabic workflow and role tests covered context, ownership, confirmation replay, emergency guidance, and unavailable-provider fallback. The role suite reported 89 checks. |
| AI subscription reporting | PASS with synthetic ledger data | A test payment and subscription record were checked against customer invoice, admin dashboard, revenue API and AI answers. This did not perform a real payment capture. |
| Complete AI checkout | BLOCKED | The test `Payment` table lacks `AIPlan` and `AIPlanDurationDays`. An attempted real service checkout returned SQL error 207. The guarded test now reports the missing columns before attempting checkout. |
| Patient chatbot and quota | BLOCKED | The test database lacks `AIUsageRequest`. Patient widget calls returned HTTP 503. The patient notification menu and authorized destinations worked independently. Quota reservation, replay and full patient chatbot tests cannot be verified on this schema. |
| PayPal transport | PASS with a test transport | Existing gateway checks verified sandbox URLs, order amount and capture idempotency headers using a fake HTTP handler. No real PayPal capture was made. |
| Live MedGemma and Ollama | NOT TESTED | The test host intentionally used an unavailable Ollama address to exercise failure handling. Live inference and voice recognition were not verified. |

The doctor-cycle suite exits nonzero while the patient chatbot check is blocked. The browser suite still checks the other roles and the patient notification menu. All database writes during tests used uniquely named disposable test accounts and fixtures. A timed-out nurse test initially left one fixture group behind. Its exact test accounts and linked rows were removed after inspection, and shared cleanup now also removes nurse schedules.

## Build and commands

- `dotnet build CarePlus.Mvc.csproj --no-restore -p:UseAppHost=false` passed with zero warnings and errors using a separate output directory.
- `dotnet build tests/HealthcareAgentChecks/HealthcareAgentChecks.csproj --no-restore -p:UseAppHost=false` passed with zero warnings and errors.
- The full solution build passed with zero warnings and errors using a separate output directory.
- The offline healthcare checks passed 142 assertions.
- The role and security suite passed 89 checks. The AI paid-usage checks passed 21 checks, and the PayPal transport checks passed using a fake HTTP handler.
- `npm run i18n:check` passed for 15 namespaces.
- The legacy doctor-search browser test was blocked by the missing `playwright` package. Invoking the legacy nurse availability test failed because its `models/page-state.js` dependency is missing. The current SQL-backed nurse workflow tests passed independently.
- Executed SQL/API suites included `tests/ai-arabic-workflows.py`, `tests/ai-nurse-cycle.py`, `tests/ai-pharmacy-cycle.py`, `tests/ai-comprehensive-cycle.py`, `tests/ai-doctor-cycle.py`, and `tests/ai-role-integration.py`.
- Browser tests ran the Arabic, doctor, nurse, pharmacy and admin checks using the local browser harness. The payment workflow test is blocked by the test schema.

## Changed files

Application files touched in this work

- `Controllers/AIController.cs`, `DTOs/PharmacySearch.cs`
- `Services/AdminReportingService.cs`, `Services/FinancialProjectionService.cs`
- `Services/AIActionExecutor.cs`, `Services/AIActionExecutor.AdminAnalytics.cs`, `Services/AIActionExecutor.Workspace.cs`
- `Services/AIConversationIntent.cs`, `Services/AIConversationState.cs`, `Services/AIService.cs`, `Services/AIService.Conversation.cs`, `Services/AIService.Workspace.cs`
- `Services/AIContactIntent.cs`, `Services/AIFinanceIntent.cs`, `Services/AIPharmacyIntent.cs`, `Services/AIQuerySemantics.cs`, `Services/AIWorkspaceIntent.cs`
- `Services/PharmacyLocationPolicy.cs`, `Services/PharmacySearchService.cs`
- `wwwroot/css/shared/assistant-widget.css`, `wwwroot/i18n/ar/ai.json`, `wwwroot/i18n/en/ai.json`
- `wwwroot/js/controllers/shared/assistant-widget.js`, `wwwroot/js/controllers/Doctor/dashboard.js`, `wwwroot/js/controllers/Pharmacy/dashboard.js`, `wwwroot/js/controllers/Admin/admin.js`

Tests and documentation

- `tests/HealthcareAgentChecks/Program.cs`, `tests/HealthcareAgentChecks/ArabicWorkflowChecks.cs`, `tests/HealthcareAgentChecks/PaymentWorkflowChecks.cs`, `tests/AIPaidUsageChecks/Program.cs`
- `tests/ai-arabic-workflows.py`, `tests/ai-arabic-browser.mjs`, `tests/ai-doctor-cycle.py`, `tests/ai-doctor-cycle-browser.mjs`, `tests/ai-nurse-cycle.py`, `tests/ai-pharmacy-cycle.py`, `tests/ai-comprehensive-cycle.py`, `tests/ai-payment-workflow.py`, `tests/ai-role-integration.py`
- `docs/ai-final-regression-report.md`

The workspace already contained extensive uncommitted changes. Existing changes were preserved. Build and restore tooling also produced generated outputs under `bin` and `obj`, including paths already tracked by Git. These were left in place to avoid discarding pre-existing work. The file list above covers the targeted source and test changes.

## Remaining limitations

- Patient chat and checkout require the existing `database/AI-Paid-Usage.sql` schema additions in the test database. The user previously declined applying this script to the test database. No migration or schema update was performed.
- A real PayPal Sandbox capture and live Ollama response were not verified. The checkout test uses an isolated fake transport and is ready to run after the test schema is available.
- Clinic nursing booking is not supported by the existing care-request service. No new business module was introduced.
- Historical notifications without a reliable record reference require explicit selection. Deleted and unauthorized records cannot be opened.
- No production data, database schema, unrelated pages or Git history were modified. No commit or push was made.
