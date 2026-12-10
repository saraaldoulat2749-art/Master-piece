# CarePlus AI Agent Progress

## Server-backed Pharmacy Search — latest evidence

- Root cause fixed: the results page previously filtered a cached browser bootstrap payload, called a missing `CarePlusPharmacy.isExpired` function, and used literal medicine-name comparison. Thus `Panadol` could not match the SQL catalogue's `Paracetamol` listings.
- Added `PharmacySearchService` and `GET /api/pharmacy/search?area=...&medicines=...`. It reads active pharmacies, listed medicines, unexpired inventory batches, quantities, and prices directly through EF Core; supports case-insensitive partial and comma-separated medicine terms, plus safe brand/generic aliases such as Panadol/Paracetamol. It returns only in-stock matched listings and actual totals.
- `Pharmacy/results.js` now calls that endpoint, renders loading/error/empty states and responsive cards from its result, refreshes in place on Update search, and only renders an order link when the returned pharmacy is open. The existing order service still revalidates provider eligibility, listing status, expiry, and stock.
- AI `SearchPharmacies` uses the same service. Targeted Arabic/English requests such as `وين بلاقي بانادول بالزرقاء؟` return interactive inventory cards and a constrained internal results link. The old exact general directory phrases retain their previous response shape.
- Live test: authenticated `GET /api/pharmacy/search?area=Zarqa&medicines=Panadol` returned the three existing Zarqa inventory listings, each with Paracetamol and positive quantity; the Arabic AI request returned the same three results. The complete disposable-fixture integration script exited successfully and read-only cleanup verification found `0` remaining `native-*` accounts. Build: 0 warnings, 0 errors; both changed JavaScript files passed `node --check`.
- Browser limitation for this run: the previously open authenticated CarePlus browser window was no longer available when verification began. HTTP/API and rendered-script syntax were tested; a fresh authenticated browser-click test was not claimed.

## Pharmacy medicine-name matching — latest evidence

- Fixed the customer pharmacy-results search so common brand and generic equivalents match without weakening stock, expiry, area, or ordering checks. For example, `Panadol` / `بانادول` now matches the existing `Paracetamol` catalogue entry. Included equivalent matching for ibuprofen/Brufen, cetirizine/Zyrtec, vitamin C/ascorbic acid, and saline/sodium chloride.
- Verified SQL read-only: three active Zarqa demo listings currently have listed Paracetamol inventory (50 units each). The prior empty result in the page screenshot was caused by string-only name matching, not area filtering or missing inventory.
- Modified `wwwroot/js/controllers/Pharmacy/results.js` and versioned its reference in `Views/Pharmacy/results.cshtml`. `node --check` and `dotnet build CarePlus.Mvc.csproj --no-restore -p:UseAppHost=false` passed with 0 warnings and 0 errors.

## Interactive seven-day appointment availability — latest evidence

- Selecting a doctor in an authenticated AI conversation now immediately calls the existing `GetAvailableSlots` action for each of the next seven Jordan dates. The action reuses `AppointmentsService.AvailableAsync`, which excludes past times, booked appointments, rejected/cancelled/expired records, provider leave, schedule breaks, unavailable doctors, and ineligible providers.
- The chat response contains only returned SQL-backed slots grouped by date, together with the selected doctor's actual name and specialty. `wwwroot/js/controllers/AI/script.js` renders the date groups and each returned time as a button. The button submits `slot YYYY-MM-DD HH:mm`; it does not contain an identifier or generated time.
- `Show more dates` loads the following seven-date window with the same server action. Direct natural-language date/time selection remains available. Selecting a slot performs a fresh availability query before a server-side `BookAppointment` confirmation token is issued; `AppointmentsService.BookAsync` repeats the availability checks inside its serializable transaction when the user confirms.
- Live authenticated integration test added to `tests/workflow-integration.py`: select fixture doctor → receive seven-day availability → request more dates → select a returned slot → confirm → verify `Appointment.Status=Pending` and My Appointments bootstrap visibility. The run printed `PASS: authenticated chat booking, SQL persistence, bootstrap visibility, action reschedule/cancel and duplicate token rejection`; scoped fixture cleanup was independently verified afterwards with `0` remaining `native-*` user records.
- Browser limitation: Edge exposed a user Visual Studio page at `localhost:5000`, while the verified build ran at `127.0.0.1:5095`. No authenticated temporary browser session was available, and login automation would require entering a test password into the UI. Therefore browser clicking of the new slot buttons is not claimed as verified in this run.

## Cart consistency and dependency fixes — latest evidence

Changed Services/AIActionExecutor.cs so agent cart operations use the same careplusCart/CarePlusUserState JSON contract as original Store and checkout pages. Previously the agent used Cart/CartItem while pages used user state. Cart prices now always resolve from active products; mutations validate quantity 1..100 and actual stock. Agent no longer removes CartItem rows referenced by historical orders.

Extended tests/workflow-integration.py with configurable CAREPLUS_TEST_URL and explicit bidirectional state assertions: agent cart write is found in SQL user state with the original website shape; original /api/user/state write is reflected in agent GetCart totals. These are HTTP/SQL data-path checks, NOT browser interaction claims.

Actual run: 105 live checks PASS, exit 0; Temporary fixture cleanup completed. Native password/validation checks 31 PASS; frontend client checks 12 PASS.

Resolved NU1603 in tests/BackendChecks/BackendChecks.csproj by explicitly selecting already compatible Microsoft.Extensions.Caching.Memory, Configuration.Abstractions, Logging 10.0.14 and System.Diagnostics.EventLog 9.0.11. Forced NuGet restore with --force --no-http-cache refreshed stale audit metadata. Both app and test project build 0 warnings/errors. Used -p:OutDir=C:\Users\user\Desktop\master.mvc\bin\verification\ because normal output is locked by Visual Studio PID 7524 and CarePlus.Mvc PID 39344; those user processes were not terminated.

Prescription audit: source search in pharmacy models/services/controllers/JS found no prescription workflow or requirement field; Medicine has ID/name/strength/dosage form/active only. Existing PharmacyService validates inventory, licence and provider approval but NOT prescriptions. Missing/invalid/expired/unauthorized/valid prescription tests are therefore unsupported by the current schema/workflow. A prescription rule source and approved validation workflow are required before certifying prescription-safe ordering. No invented approval was added.

Remaining: profile fields beyond phone, generalized contextual selection, medical safety/scope adversarial tests, browser scroll/click recovery and full authenticated UI tests, prescription enforcement, complete controller audit and per-operation coverage. Existing 105 tests do not establish full-platform completion.

| Area | Implemented | Actual new verification | Remaining |
|---|---|---|---|
| Cart | Shared website state; server prices/stock/quantity | SQL shape + original state API to agent total PASS | Browser changes both directions, contextual chat coverage |
| Checkout | Existing confirmed chat order flow | Regression PASS | Price-change confirmation binding, browser |
| Pharmacy | Existing chat order/cancel | Regression PASS | Prescription rule source/validation; general selection |
| Home care | Existing nursing chat request/cancel | Regression PASS | Companion and general scheduling UI |
| Profile | Existing phone change | Regression PASS | Other fields and reauthentication |
| Notifications | Existing ID-based read action | Regression PASS | Ordinal selection and UI |
| Appointments | Existing booking/reschedule/cancel | Regression PASS | Specialty/name filtering coverage and browser |

## Transactional pharmacy, care, profile and notification verification

- Added CreatePharmacyOrder / CancelPharmacyOrder registry handlers reusing PharmacyService. Commands: order medicine ID QUANTITY / اطلب الدواء ID QUANTITY, address: / عنوان:, أكد; cancel pharmacy order ID / الغي طلب الصيدلية ID then أكد. Server retrieves listing price; stock/eligibility/approval/ownership rules run in existing service. Pending is not paid. This adds no prescription verification system: current Medicine schema has no prescription flag/document approval and existing pharmacy service remains authoritative. Production prescription enforcement therefore is NOT certified.
- Added change my phone NUMBER / غير رقم تلفوني NUMBER, preserving own current profile fields and using UpdateProfile with confirmation. Verified SQL phone update for temporary patient only. Other field updates and sensitive account reauthentication are pending.
- Added home care / بدي ممرض بالبيت -> nurse ID -> YYYY-MM-DD HH:mm HOURS -> name: -> address: -> confirmation -> existing CareRequestsService; actual nurse hourly price shown, provider approval remains Pending. cancel care request ID confirms and executes cancellation.
- Extended live tests: 102 checks PASS, exit 0, cleanup completed. New conversations verify pharmacy order/cancel and stock restoration, phone update SQL, care request total/ownership and cancellation, Arabic appointment cancellation SQL, notification read SQL. Existing backend checks 31 PASS (NU1603 warnings from cached test dependencies); frontend checks 12 PASS. Main application build 0 warnings/errors.
- Frontend pharmacy inventory in Records now has actual order-selection buttons (quantity 1), disabled when unavailable. Replaced inert generic array buttons with text rows. These latest controls have syntax validation but no successful click-based order test yet.
- Browser attempt: Edge opened /AI/index.html, actual chat controls and Arabic input were observed. Send click failed `coordinate input geometry is unavailable`. Refreshed window with screenshot and retried once: `point (1238, 976) is outside window bounds { originX: 0, originY: 0, width: 1536, height: 816 }`. This is an off-screen accessibility geometry problem, not SQL failure. Required next browser step: scroll the chat input into the visible viewport, recapture state, then retry. Browser send/confirmation execution remains unverified.
- Modified: Services/AIActionRegistry.cs, Services/AIActionExecutor.cs, Services/AIConversationState.cs, Services/AIService.cs, wwwroot/js/controllers/AI/script.js, tests/workflow-integration.py, docs/AI-Agent-Progress.md.
- Remaining: complete medication/nurse/service selection by name/ordinal, prescription verification requirements, unrestricted conversational parameter extraction, hospital companion care, all profile fields/reauthentication, cart website state consistency, all remaining notifications/navigation/favorites/account routes, full controller coverage matrix, expiry/isolation and browser tests. Full-platform completion is not claimed.

## Transactional chat continuation

- Added checkout conversation: `checkout` / `بدي أطلب المنتجات` → `address: ...` / `عنوان: ...` → server cart and total plus standard delivery → ConfirmationRequired → `أكد` → StoreService.CheckoutAsync. Returned real order remains Pending; no payment claim. Empty/invalid address paths reject before submission.
- Added conversational commands `غير الموعد ID YYYY-MM-DD HH:mm`, `reschedule appointment ID YYYY-MM-DD HH:mm`, `الغي الموعد ID`, `cancel appointment ID`, and `read notification ID` / `اقرأ الإشعار ID`. They use existing confirmation mechanism and handlers. Cancellation/notification routing is implemented but not newly exercised by this run.
- Extended existing state only with AwaitingDeliveryAddress. Pending cancellation clears state; delivery details expire. No new architecture, schema or migration.
- Live test result: 84 checks passed, exit 0, Temporary fixture cleanup completed. New conversational tests verify Arabic reschedule and SQL time change; checkout address/summary/confirmation, actual SQL order ownership, total 7 JOD for test product 4.5 plus delivery 2.5, Pending status, and cleanup via existing cancel service. Cart setup and order cancellation in this test use original API, not chat.
- Modified: Services/AIService.cs, Services/AIConversationState.cs, tests/workflow-integration.py, docs/AI-Agent-Progress.md.
- Build: 0 warnings/errors after stopping locked test host. Browser interactions, full pharmacy ordering, home-care collection, profile update conversation, contextual notifications, cart website synchronization, arbitrary-language intent coverage and complete feature audit are still pending; full-platform completion is not claimed.

## Latest module read integrations and live verification

Added registered actions SearchPharmacies, GetProfile, GetMyCareRequests, GetCareServices. Exact Arabic/English commands are routed before generic model generation; anonymous callers receive sign-in guidance. Read handlers reuse UserDataService and active CareService entities. Frontend Records rendering uses textContent, never model HTML.

Modified files: Services/AIActionRegistry.cs, Services/AIActionExecutor.cs, Services/AIService.cs, wwwroot/js/controllers/AI/script.js, tests/workflow-integration.py, docs/AI-Agent-Progress.md.

Live result: 76 checks passed against authorized CarePlusSystemDB with disposable fixtures; cleanup completed, exit 0. Four new authenticated Arabic chat read commands passed in addition to the prior booking/SQL/bootstrap checks. Existing API checks for store/pharmacy/care still are not counted as conversational ordering tests. Native frontend client tests: 12 passed; AI JavaScript syntax passed. Build had no source warnings/errors; an earlier concurrent running DLL caused copy retry warnings until the app was stopped.

| Workflow | Action/service | Chat/UI status | Verification | Remaining |
|---|---|---|---|---|
| Pharmacy browse | SearchPharmacies/UserDataService | Arabic+English command, Records cards | authenticated Arabic chat PASS | medication selection/order conversation |
| Profile view | GetProfile/UserDataService | own user only, Records card | authenticated Arabic chat PASS | conversational field updates/reauthentication |
| Care services | GetCareServices/EF existing active services | Records cards | authenticated Arabic chat PASS | selection, schedule, submission conversation |
| Care history | GetMyCareRequests/UserDataService | Records cards | authenticated Arabic chat PASS | conversational cancellation |
| Appointments | existing handlers/AppointmentsService | booking flow functional | chat booking + SQL + bootstrap PASS | dentist filters, cancel/reschedule chat, browser |
| Store/cart/checkout/orders | existing handlers/StoreService | partial routing and UI | original API tests PASS | complete chat checkout/cart synchronization |
| Notifications | existing handlers/UserDataService | partial routing | ownership API behavior previously checked | conversational selection/read controls |

No browser automation was executed in this continuation; no browser unavailability error has been established. Full-platform completion remains pending. Next: finish module-specific interactive selections and confirmation summaries, then extend the live suite to exercise each through chat and run actual browser automation.

## Authorized live SQL verification

- User confirmed CarePlusSystemDB is the available database; ran tests with random disposable fixture accounts/providers only and completed cleanup successfully.
- Extended tests/workflow-integration.py to drive patient authentication, Arabic general doctor search, real doctor selection, date/slots, confirmation summary and natural-language أكد through /api/ai/chat.
- Verified no Appointment row exists before confirmation; after confirmation verified SQL PatientUserID/Status=Pending and visibility in /api/user/bootstrap appointments (the original page data source).
- Verified reschedule and cancellation through /api/ai/action with server tokens; duplicate token execution rejected. These two operations were NOT tested as conversational flows.
- Suite result: PASS 72 live native workflow/security/routing checks, exit code 0; Temporary fixture cleanup completed. Includes existing pharmacy FEFO stock restoration, home care prices/ownership and store checkout/cancellation tests. Those module tests exercise original APIs, not chatbot workflows.
- App started using dotnet bin/Debug/net10.0/CarePlus.Mvc.dll --urls http://127.0.0.1:5089. dotnet run --no-build failed because the earlier UseAppHost=false build has no .exe; launching the DLL resolved it.
- Remaining: dentist-specific filtering, actual browser clicks, conversational cancellation/rescheduling, pharmacy/home-care/profile/cart end-to-end chat workflows, expiry/conversation-isolation tests. No browser test or full-platform completion claimed.

## Current testing authorization checkpoint

- Read current progress and inspected the appointment conversation flow.
- Only one configured database connection is present: CarePlusSystemDB. No separate test database configuration was found. The user now explicitly prohibits modifying production data; waiting for identification/authorization of a safe development database before creating test patients or bookings. Connectivity itself is not the blocker.
- Added missing frontend Slots renderer: each server-returned slot is a real button submitting that time through the existing chat endpoint.
- Verified dotnet build --no-restore -p:UseAppHost=false: 0 warnings/errors; node --check on AI script: passed.
- Authenticated booking persistence, cancellation/rescheduling and browser interaction are still unverified. No database writes performed in this continuation. Full-platform workflow completion is not claimed.

## Current verified runtime findings

- Live SQL connectivity succeeded using the configured Windows authentication outside sandbox: CarePlusSystemDB, 10 DoctorProfile rows. Ollama /api/tags returned medgemma1.5:4b. No model change was made.
- Found and fixed chat identity lookup: authentication uses ClaimTypes.NameIdentifier, not userId. Previous chat actions therefore did not reliably receive patient identity.
- Fixed doctor search/detail SQL to use actual User.FullName instead of nonexistent FirstName/LastName columns.
- Added conversational doctor selection by stored name/ordinal/ID, date parsing (ISO/tomorrow in Asia/Amman), real AvailableAsync slot retrieval, validated slot selection and server-issued booking confirmation. This code path still needs authenticated end-to-end booking verification; it is not marked complete.
- Ran application on http://127.0.0.1:5093 and passed all 19 existing HTTP/CSRF/unauthorized/Razor tests. These tests do not verify booking persistence or browser clicks.
- Build passes with 0 warnings/errors using dotnet build --no-restore -p:UseAppHost=false. A normal build initially failed MSB3027/MSB3021 because CarePlus.Mvc.exe was held by an already running process; disabling apphost avoids that executable lock.
- No SQL writes, database reset, or migrations were performed in this continuation. No authenticated chatbot/browser test was performed, and no technical browser/SQL blocker has been established. Pharmacy/home care/profile/checkout vertical flows and the remaining selection/authorization/confirmation tests remain incomplete.

## Completed and verified

- Existing allowlisted appointment actions remain registered and compiled: doctor search, details, availability, booking, appointment list, cancellation, and rescheduling.
- Existing C# appointment service is the persistence boundary; no new tables or migrations were added.
- Server-side confirmation tokens remain user/action/parameter-bound, expiring, and single-use.
- Basic natural-language appointment recognition and doctor-selection messages are connected in `AIService`.
- `GetMyAppointments` natural-language routing is connected.
- `AIConversationState` stores user-scoped appointment selections and short follow-up date/time values.
- MedGemma response sanitization and scope restrictions remain active.
- `dotnet build CarePlus.Mvc.csproj --no-restore`: 0 warnings, 0 errors.

## Pending vertical integrations

- Appointment state still needs the final slot-selection-to-confirmation-to-execution loop and end-to-end SQL verification after the latest routing changes.
- Pharmacy action handlers and chatbot cards.
- Medical Store, cart, checkout, and order action handlers/cards.
- Home Care action handlers/cards.
- Profile and notification action handlers/cards.
- Natural-language routing for every registered action, beyond the current appointment/list paths.
- Frontend handling of ConfirmationToken responses and confirmation buttons.
- Full multi-turn state persistence beyond the current in-memory process state.

## Blockers/limitations

- The existing project has no single generic action contract for all modules; each module must be mapped to its current service/controller contracts without inventing operations.
- SQL-backed end-to-end verification for the remaining modules requires a running authorized SQL Server test session. No database reset or destructive migration is permitted.
- The local MedGemma model can emit long reasoning before its final marker; the existing sanitizer and larger generation budget are retained.

## Latest functional additions

- Registered and implemented real handlers for `SearchProducts`, `CheckoutStore`, `GetMyOrders`, `CancelStoreOrder`, `CreateCareRequest`, `CancelCareRequest`, and `GetNotifications` using `StoreService`, `CareRequestsService`, and `UserDataService`.
- Added natural-language routing for product searches and order-history requests in `AIService`.
- Checkout remains confirmation-gated and produces the existing pending-payment order state; no payment success is fabricated.
- Build after these changes: 0 warnings, 0 errors.
- SQL-backed end-to-end execution of the newly added handlers remains pending because no test session was run in this continuation; no database records were changed by compilation.

## Current continuation additions

- Added real cart handlers: `GetCart`, `AddToCart`, `UpdateCartQuantity`, and `RemoveFromCart`, using the existing `Cart`, `CartItem`, and `Product` EF entities.
- Added `UpdateProfile` through the existing `AccountStateService.UpdateProfileAsync` validation path.
- Added `MarkNotificationRead` with user ownership enforced in the SQL update and `GetNotifications` routing.
- Added natural-language routing for cart and notification retrieval.
- Build remains clean: 0 warnings, 0 errors.
- These new actions have not yet received live SQL/browser end-to-end execution in this continuation; they are implemented but not marked verified.

## Context and confirmation integration

- Product search results now populate the existing server-side conversation state with validated product IDs.
- `ضيفه عالسلة`/`add to cart` resolves the selected or first displayed product from server state and invokes `AddToCart`; it does not accept a client-supplied arbitrary ID through the conversational path.
- The pending add operation stores exact parameters and its server-issued ConfirmationToken; `أكد` executes the single-use token and `الغى` clears the pending state.
- Chat UI now renders confirmation and cancellation buttons that submit the same natural-language confirmation path.
- JavaScript syntax, native client tests, and BackendChecks pass. Live SQL/browser verification of this new multi-turn flow remains pending.

## Latest contextual cart additions

- Added Arabic/English ordinal resolution for displayed products: `الأول`, `الثاني`, `الثالث`, `first`, `second`, `third`.
- `ضيف المنتج الثاني عالسلة` resolves the second product from server conversation state and creates the existing confirmation-gated AddToCart operation.
- `خلي الكمية 3` updates the previously selected product through the existing cart entities and validates the quantity.
- `احذف المنتج الأول` removes the first displayed product through the existing cart entity path.
- Product-result state expires after 15 minutes.
- Build and BackendChecks pass; live authenticated SQL/browser verification is still required for persistence and page visibility.
