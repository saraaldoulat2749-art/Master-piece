# Nabda AI targeted regression report

## Scope and verification

The existing MVC assistant, MedGemma/Ollama integration, authorization, payment and subscription flows were retained. No database schema changes, production writes, commits or pushes were made. The SQL tests use uniquely marked, disposable records in `CarePlusSystemDB_Test` and remove them afterward. The test harness refuses other database names.

The patient **service** checks call the real `AIService` with the test database and an unavailable model. This does not verify the patient widget over HTTP. The test database lacks `AIUsageRequest` and the AI plan payment columns, so the patient widget and complete AI checkout remain blocked. The four professional roles use the authenticated widget API. Browser checks use local Chrome/Edge and the test host. GPS coordinates are controlled browser overrides.

## Targeted questions

The following results use actual test records. PASS for patient conversation means service-level verification unless noted. Shared causes are grouped in the table.

| Original question or workflow | Root cause | Expected and observed result | Status |
| --- | --- | --- | --- |
| وين بلاقي بنادول بإربد؟ / Where can I find Panadol in Irbid? | The initial lookup discarded the city and could widen the search. | Only the Irbid pharmacy with matching stock was returned. GPS was unnecessary. | PASS |
| Nearby pharmacy in Irbid and Amman | Stale, inaccurate or contradictory coordinates and unbounded results could mislead. | Fresh browser coordinates reached the real API. Results respected radius and distance order, and stale fixes were rejected. | PASS |
| احجزلي بموعد مش متاح / احجزلي بموعد مش متاح بكرا | Date follow-ups could run before the unavailability check and leave an earlier confirmation pending. | The service rejects the request without creating a booking, clears the pending confirmation, and retrieves actual alternatives for the selected doctor and date. | PASS |
| مين الأرخص بينهم؟ / شو مواعيد أول دكتور؟ / احجزلي بكرا | Follow-ups could lose the displayed doctors or date. | Actual fees and Jordan-date slots were used, then booking required confirmation and persisted for the owner. | PASS |
| ألغي أول موعد | The ordinal could be resolved against a different list. | The displayed eligible appointment was confirmed and cancelled in SQL. Ownership was checked. | PASS |
| بدي ممرض يجي عالبيت / hospital accompaniment | Nursing requests could be routed to doctor search. | Existing home and hospital companion workflows were returned. A confirmed home request persisted. | PASS |
| Clinic nursing booking | The existing care catalog and booking service have no supported clinic nursing booking. | The assistant explains the limitation rather than inventing a service. | BLOCKED |
| فرجيني أجهزة قياس الضغط بالمتجر / الأرخص / شو موجود بسلتي؟ | Product requests could route to medical advice or lose the displayed items. | Matching catalog IDs, price ordering, cart contents and confirmed cart persistence were checked. | PASS |
| فرجيني حجوزات الأسبوع الجاي | Calendar ranges were applied incorrectly. | Only appointments in the next Jordan calendar week were returned, matching SQL. | PASS |
| كم المبلغ اللي استلمته فعلياً بعد إتمام الزيارات؟ | Payment, estimated commission and profile earnings were conflated. | The response equals the Doctor Profile completed-service projection, with no bank-transfer claim. | PASS |
| Doctor commission percentage, amount and period | Recorded and estimated commission could be mixed with earnings. | Configured rate, recorded ledger and profile estimates are labeled separately and checked against the dashboard and SQL. | PASS |
| ارفض الحجز الثاني / السبب عدم التوفر | A rejection reason could be interpreted as a new schedule question. | The selected appointment and reason persisted through confirmation. The existing service validates the transition. | PASS |
| عندي مرافقة بالعيادة؟ / عندي مرافقة بالمستشفى؟ / فرجيني مواعيد المستشفى | Location terms were missed or treated as general dashboard questions. | Only the authenticated nurse's matching requests were returned. Clinic has no matching catalog service in the test data. | PASS |
| شو الخدمات اللي بقدمها؟ / كم سعر كل خدمة؟ / شو أغلى خدمة عندي؟ | Service prices could be treated as earnings. | Actual assigned services, hourly price and known location were returned. Missing information is left unspecified. | PASS |
| كم المبلغ اللي استلمته فعلياً؟ / كم أرباحي هاد الأسبوع؟ / كم ربحت هاد الشهر؟ | Service dates, payment dates and estimated net were mixed. | Nurse Profile and requested Jordan periods match the relevant projection. Received amounts are separately labeled. | PASS |
| اقبل أول طلب / ارفض الطلب الثاني / غير حالة الطلب لجاهز | A missing prior list or a reason could replace the intended action with a list. | Eligible owned records can be selected, confirmed and updated through existing services. Invalid transitions and foreign records are rejected. | PASS |
| ارفض الطلب الثاني / السبب عدم التوفر (nurse) | The reason could be routed as a new question. | The selected nursing request remained pending until confirmation, then changed to Rejected in SQL and the dashboard. | PASS |
| كم حبة بنادول عندي بالمخزون؟ | A stock quantity was confused with dosage or failed Arabic/English matching. | The actual owned Panadol stock was returned as a quantity. | PASS |
| شو الأدوية اللي مخزونها أقل من 10؟ / greater than 50 / equals 0 | Numeric comparisons were not applied before paging. | Only SQL-matching inventory was returned. Empty and historical queries are handled explicitly. | PASS |
| شو أغلى دواء عندي؟ / شو أرخص دواء عندي؟ | Price extrema returned a full inventory. | Only eligible price extrema, including ties, were returned. | PASS |
| شو أكثر دواء انباع؟ / كم وحدة دواء بعت هاد الشهر؟ | Sales were confused with stock or a complete report. | Sold quantities came from eligible order items. The monthly count was returned directly. | PASS |
| كم نوع دواء عندي؟ / كم طلب معلق عندي؟ | Count requests could return lists or the wrong metric. | Counts matched the same inventory and pending-order filters used by the dashboards. | PASS |
| شو أكثر خدمة عليها طلب؟ / شو أكثر منتج انباع؟ | Aggregation and ranking were not reduced to the requested maximum. Product sales need order-item joins. | Highest SQL group and count were returned, including ties. | PASS |
| شو المنتجات اللي مخزونها أقل من 5؟ | Stock filtering happened after listing. | Matching count and records were filtered before pagination. | PASS |
| كم عمولة الموقع من حجوزات الأطباء؟ / كم عمولة الموقع من خدمات التمريض؟ / كم عمولة الموقع من طلبات الصيدليات؟ | The service type was ignored and all commission totals were returned. | Each answer used only its requested payment type and the configured rate. | PASS |
| كم إيرادات المنصة؟ / كم دخل الموقع من اشتراكات AI؟ | Commission-only revenue missed direct store and verified AI payments. | Shared dashboard ledger totals included the correct sources without counting provider earnings twice. | PASS |
| اكتبلي مسودة رد على أول شكوى | An inquiry was mistaken for a complaint. | With no complaint, the assistant offered an inquiry instead. | PASS |
| اكتبلي مسودة رد على أول استفسار / اكتبلي رد على أول رسالة | The draft could lose its category or be generic. | The selected message's subject and topic informed an unsent draft for review. | PASS |
| كم رسالة غير مقروءة؟ / لخصلي رسائل التواصل اليوم | Contact analytics could return unrelated records or counts. | The unread count and today's matching messages were verified against SQL. | PASS |
| فرجيني إشعاراتي / افتح أول إشعار / افتح ثاني إشعار | A displayed notification could lose its entity reference or resolve to a generic page. | With no prior list the assistant displayed choices. First and second references marked the corresponding records read. Authorized links, unread counts, deleted and foreign references were checked. | PASS |

## Changes

- `Services/AIQueryFilters.cs`, `AIWorkspaceIntent.cs`, `AIWorkspaceDates.cs`, `AIPharmacyIntent.cs`, `AIContactIntent.cs`, `AIConversationIntent.cs`, `AIConversationState.cs` — shared intent, numeric filters, dates and context.
- `Services/AIService.cs`, `AIService.Conversation.cs`, `AIService.Workspace.cs`, `PharmacyLocationPolicy.cs` — patient lookup, guarded booking, notification and contact context.
- `Services/AIActionExecutor.Workspace.cs`, `AIActionExecutor.AdminAnalytics.cs`, `FinancialProjectionService.cs` — authorized filters, requested metrics, drafts and shared financial projections.
- `Services/NotificationRoutes.cs`, `Controllers/UserCycleController.cs` — shared authorized MVC destination values.
- `wwwroot/js/controllers/shared/assistant-widget.js`, `wwwroot/css/shared/assistant-widget.css` — existing widget button styles and readable interaction states.
- `tests/HealthcareAgentChecks/Program.cs`, `TargetedProbe.cs`, `ArabicWorkflowChecks.cs`, `tests/ai-final-targeted.py`, `ai-doctor-cycle.py`, `ai-pharmacy-cycle.py`, `ai-comprehensive-cycle.py`, `ai-doctor-cycle-browser.mjs`, `ai-arabic-browser.mjs` — test-only service probe, browser diagnostics and regression assertions.
- `docs/ai-targeted-regression-2026-12-21.md` — this report.

## Build and regression results

- MVC and HealthcareAgentChecks builds passed with zero warnings and errors. JavaScript syntax and Python compilation checks passed.
- Targeted SQL/API checks passed with no failures, including no-history and first/second notification selection across all five roles. The pharmacy, nurse and comprehensive suites passed.
- The Arabic workflow suite passed 142 offline checks and 31 SQL-backed workflow checks. Browser GPS-to-API checks passed for Irbid and Amman. The selected-doctor unavailable-booking regression was verified after the final fix.
- The role suite passed 89 authorization, ownership, confirmation, navigation and provider-failure checks. Patient quota tests were skipped because the required table is absent.
- The doctor suite passed its executed date, action, finance, notification and browser checks. Its exit code is 1 because patient chatbot notifications are blocked by the missing table. Browser notification-menu navigation passed for the patient, and chatbot cards passed for the other four roles.
- Browser confirmation text contrast was checked in hover, focus, active and disabled states. The active state used a real mouse event.
- The AI payment workflow exited 2 as BLOCKED because `Payment.AIPlan` or `Payment.AIPlanDurationDays` is missing in the test database. Synthetic verified AI payment records were separately checked against the dashboard and invoice. No live payment was captured.

To reproduce the targeted run, build `tests/HealthcareAgentChecks/HealthcareAgentChecks.csproj` with `-p:UseAppHost=false -p:OutputPath=bin/targeted-release-check/`. Set `AI_TEST_DLL` to `bin/targeted-release-check/CarePlus.Mvc.dll` and `AI_PROBE_DLL` to `tests/HealthcareAgentChecks/bin/targeted-release-check/HealthcareAgentChecks.dll`, then run `python -u tests/ai-final-targeted.py`.

## Limitations

- No live MedGemma/Ollama inference, voice recognition or real payment capture was verified. The test host deliberately exercises provider failure handling.
- Full patient widget and AI checkout remain blocked by the test schema. No migration was run because test-schema changes were not authorized.
- Pharmacy acquisition costs and actual bank transfers are not established by the available records. The assistant does not infer them.
- Clinic nursing booking is not available in the existing service. No unsupported module was added.
