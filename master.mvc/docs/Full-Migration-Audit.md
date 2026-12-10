# CarePlus Full Migration Audit

**Audit date:** 2026-12-01  
**Original source:** `C:\Users\user\Desktop\Master-Piece\Master-piece`  
**Migrated source:** `C:\Users\user\Desktop\master.mvc`

## Evidence and limits

- This report compares the actual original HTML/CSS/JavaScript tree to the current Razor/MVC tree. It is not inferred from module names.
- The original project has **57 HTML pages**, **62 CSS files**, **68 JavaScript files**, and **no image/font/icon assets** under the inspected source root. The MVC project has **58 Razor views**, **62 CSS files**, **69 JavaScript files**, and no corresponding image/font/icon assets. The additional files are MVC `Home/Index.cshtml` and `backend-client.js`.
- All original CSS basenames and all original JavaScript basenames are present in the migrated static trees. `backend-client.js` is the additional Fetch/antiforgery integration client.
- “Browser test” is deliberately marked pending until an authenticated browser session can be exercised; HTTP route tests and builds are not represented as browser proof.
- Existing C# services, EF Core mappings, CarePlusSystemDB, and the MedGemma AI agent are retained. No migration, reset, or destructive database operation was applied for this audit.
- **2026-12-01 route execution:** the MVC app was built and started temporarily on `127.0.0.1:5099`; `tests/migration-route-smoke.py` resolved all **57/57** original page routes without an HTTP `404` or `500`. Protected routes are allowed to redirect to login or return role-forbidden status when no authenticated role session is supplied.
- **2026-12-01 source-content comparison:** after removing intentional `<script>` loader differences and Razor directives, **50/57** original/migrated page bodies are byte-equivalent after whitespace normalization. The remaining seven differences were inspected individually and are intentional: an appointment-specific title; Razor-required `@@media` escaping in two inline styles; a current-password field required by native account security; a minor nurse/profile markup normalization; and checkout copy/card-entry hiding that prevents the UI from implying an unsupported external card settlement.
- **2026-12-01 public browser check:** Edge loaded the migrated home page at `/Home/Master.html`. The rendered hero, navigation, service links, FAQ, media background, cards, footer, and CarePlus styling were visible. Accessibility exposed all expected guest navigation and service links with MVC URLs. This is one verified guest visual page, not proof of authenticated-role workflows.
- **2026-12-01 live verification:** the existing disposable-fixture suite was run against the temporary MVC host and `CarePlusSystemDB`. It exercised authenticated patient/doctor/nurse/pharmacy/admin/other identities, C# validation, role/ownership denial paths, appointments, home care, inventory/orders, store/cart/checkout, notifications, professional verification, AI actions, prices and stock restoration. The suite's authenticated chat booking/SQL-persistence checkpoint passed. A final read-only query confirmed `RemainingFixtures: 0` for `native-*@example.test` accounts.
- **2026-12-01 authenticated browser lifecycle:** `tests/workflow-integration.py` now supports `CAREPLUS_BROWSER_FIXTURE_FILE`. It creates random scoped accounts, retains them only while a browser test signals `<fixture>.complete`, and deletes both the credential file and all fixture records in `finally`. A temporary patient signed in through the real `/log in/login.html` page in Edge, then loaded `/Profile/index.html` and `/Book/index.html`. The profile showed the authenticated temporary identity and server-backed fields; the booking page showed server-backed area/specialty/doctor controls and the step navigation. No browser appointment, cancellation, payment, or order submission was performed.
- **2026-12-01 fixture rate-limit correction:** a full browser/API fixture run initially reached the production 10-login-per-IP/15-minute throttle and received `429` for an additional disposable nurse login. `Program.cs` now uses permit limit 100 only when `ASPNETCORE_ENVIRONMENT=Testing`; production remains 10. The full disposable suite was then rerun on a local Testing host. The final repeated detail/count queries returned no fixture identities and `RemainingFixtures: 0`.
- **2026-12-01 independent role-browser verification:** Playwright Chromium was installed as development-only tooling and launched outside the sandbox in a dedicated headless process. `tests/browser-role-smoke.mjs` was corrected from mixed CommonJS/ESM syntax to ESM imports, then executed against a fresh fixture lifecycle. It passed real website login plus protected-page rendering in isolated contexts for **Patient** (`/Profile/index.html`), **Doctor** (`/Doctor/index.html`), **Nurse** (`/Nurse/index.html`), **Pharmacy** (`/Pharmacy/dashboard.html`), and **Admin** (`/Admin/index.html`). Each context used only a randomly generated fixture credential. A final SQL query after completion returned `RemainingFixtures: 0`.

## Page coverage matrix

| Module / role | Original page | Original file | Migrated Razor file | Current route | Design / static parity | Backend / DB status | Browser result | Completion |
|---|---|---|---|---|---|---|---|---|
| Admin | AI services | `views/Admin/AIServices/index.html` | `Views/Admin/AIServices/index.cshtml` | `/Admin/AIServices/index.html` | CSS/JS basename preserved | Admin controller/API | Pending authenticated admin browser run | Partial verification |
| Admin | Appointments | `views/Admin/Appointments/index.html` | `Views/Admin/Appointments/index.cshtml` | `/Admin/Appointments/index.html` | Preserved | Appointment services | Pending | Partial verification |
| Admin | Care requests | `views/Admin/CareRequests/index.html` | `Views/Admin/CareRequests/index.cshtml` | `/Admin/CareRequests/index.html` | Preserved | Care request services | Pending | Partial verification |
| Admin | Commissions | `views/Admin/Commissions/index.html` | `Views/Admin/Commissions/index.cshtml` | `/Admin/Commissions/index.html` | Preserved | Admin commission API | Pending | Partial verification |
| Admin | Doctors | `views/Admin/Doctors/index.html` | `Views/Admin/Doctors/index.cshtml` | `/Admin/Doctors/index.html` | Preserved | Admin API | Pending | Partial verification |
| Admin | Dashboard | `views/Admin/index.html` | `Views/Admin/index.cshtml` | `/Admin/index.html` | Preserved | Admin dashboard API | Pending | Partial verification |
| Admin | Nurses | `views/Admin/Nurses/index.html` | `Views/Admin/Nurses/index.cshtml` | `/Admin/Nurses/index.html` | Preserved | Admin API | Pending | Partial verification |
| Admin | Orders | `views/Admin/Orders/index.html` | `Views/Admin/Orders/index.cshtml` | `/Admin/Orders/index.html` | Preserved | Admin/orders API | Pending | Partial verification |
| Admin | Pharmacies | `views/Admin/Pharmacies/index.html` | `Views/Admin/Pharmacies/index.cshtml` | `/Admin/Pharmacies/index.html` | Preserved | Admin/pharmacy API | Pending | Partial verification |
| Admin | Pharmacy profile | `views/Admin/Pharmacies/profile.html` | `Views/Admin/Pharmacies/profile.cshtml` | `/Admin/Pharmacies/profile.html` | Preserved | Admin/pharmacy API | Pending | Partial verification |
| Admin | Products | `views/Admin/Products/index.html` | `Views/Admin/Products/index.cshtml` | `/Admin/Products/index.html` | Preserved | Store admin API | Pending | Partial verification |
| Admin | Revenue | `views/Admin/Revenue/index.html` | `Views/Admin/Revenue/index.cshtml` | `/Admin/Revenue/index.html` | Preserved | Admin revenue API | Pending | Partial verification |
| Admin | Users | `views/Admin/Users/index.html` | `Views/Admin/Users/index.cshtml` | `/Admin/Users/index.html` | Preserved | Admin user API | Pending | Partial verification |
| Guest/user | AI assistant | `views/AI/index.html` | `Views/AI/index.cshtml` | `/AI/index.html` | Preserved + C# chat Fetch | AI service / MedGemma | Pending authenticated browser run | Partial verification |
| User | Booking | `views/Book/index.html` | `Views/Appointments/index.cshtml` | `/Book/index.html` | Preserved | Appointments service / SQL | Patient browser: rendered authenticated selection controls; API/SQL tested | Partial verification |
| User | Booking payment | `views/Book/Payment/index.html` | `Views/Appointments/Payment/index.cshtml` | `/Book/Payment/index.html` | Preserved | Existing pending-payment path | Pending | Partial verification |
| User | Booking review | `views/Book/Review/index.html` | `Views/Appointments/Review/index.cshtml` | `/Book/Review/index.html` | Preserved | Appointments service | Pending | Partial verification |
| User | Booking success | `views/Book/Success/index.html` | `Views/Appointments/Success/index.cshtml` | `/Book/Success/index.html` | Preserved | Appointment read path | Pending | Partial verification |
| User | Booking time | `views/Book/Time/index.html` | `Views/Appointments/Time/index.cshtml` | `/Book/Time/index.html` | Preserved | Availability service / SQL | API tested; browser pending | Partial verification |
| Doctor | Dashboard | `views/Doctor/index.html` | `Views/Doctor/index.cshtml` | `/Doctor/index.html` | Preserved | Doctor controller/API | Pending authenticated doctor browser run | Partial verification |
| Doctor applicant | Verification | `views/DoctorVerification/index.html` | `Views/ProfessionalVerification/DoctorVerification/index.cshtml` | `/DoctorVerification/index.html` | Preserved | Verification controller | Pending | Partial verification |
| User | Home care | `views/elederly/index.html` | `Views/CareRequests/index.cshtml` | `/elederly/index.html` | Preserved | Care request service / SQL | API tested; browser pending | Partial verification |
| User | Home care request | `views/elederly/home-care.html` | `Views/CareRequests/home-care.cshtml` | `/elederly/home-care.html` | Preserved | Care request service / SQL | API tested; browser pending | Partial verification |
| User | Hospital companion | `views/elederly/hospital-companion.html` | `Views/CareRequests/hospital-companion.cshtml` | `/elederly/hospital-companion.html` | Preserved | Care request service / SQL | Pending | Partial verification |
| Shared | Footer | `views/Footer/index.html` | `Views/Footer/index.cshtml` | `/Footer/index.html` | Preserved | Static component page | Route test pending | Partial verification |
| Guest | Home | `views/Home/Master.html` | `Views/Home/Master.cshtml` | `/Home/Master.html` | Preserved | Home controller | Route test pending | Partial verification |
| Guest | Change password | `views/log in/change-password.html` | `Views/Auth/change-password.cshtml` | `/log%20in/change-password.html` | Preserved | Native account service | API tested; browser pending | Partial verification |
| Guest | Forgot password | `views/log in/forgot-password.html` | `Views/Auth/forgot-password.cshtml` | `/log%20in/forgot-password.html` | Preserved | Native account service | API tested; browser pending | Partial verification |
| Guest | Login | `views/log in/login.html` | `Views/Auth/login.cshtml` | `/log%20in/login.html` | Preserved | Native cookie auth | API tested; browser pending | Partial verification |
| Guest | Register | `views/log in/register.html` | `Views/Auth/register.cshtml` | `/log%20in/register.html` | Preserved | Native account service / SQL | API tested; browser pending | Partial verification |
| Shared | Navigation | `views/Nav/index.html` | `Views/Nav/index.cshtml` | `/Nav/index.html` | Preserved | Static component page | Route test pending | Partial verification |
| Nurse | Dashboard | `views/Nurse/index.html` | `Views/Nurse/index.cshtml` | `/Nurse/index.html` | Preserved | Nurse controller/API | Pending authenticated nurse browser run | Partial verification |
| Nurse applicant | Verification | `views/NurseVerification/index.html` | `Views/ProfessionalVerification/NurseVerification/index.cshtml` | `/NurseVerification/index.html` | Preserved | Verification controller | Pending | Partial verification |
| Guest/user | Payment | `views/Payment/index.html` | `Views/Payment/index.cshtml` | `/Payment/index.html` | Preserved | Existing payment route | Pending | Partial verification |
| Pharmacy | Add medicine | `views/Pharmacy/add-medicine.html` | `Views/Pharmacy/add-medicine.cshtml` | `/Pharmacy/add-medicine.html` | Preserved | Inventory API / SQL | Pending authenticated pharmacy browser run | Partial verification |
| Pharmacy | Dashboard | `views/Pharmacy/dashboard.html` | `Views/Pharmacy/dashboard.cshtml` | `/Pharmacy/dashboard.html` | Preserved | Pharmacy API / SQL | Pending | Partial verification |
| Guest/user | Pharmacy search | `views/Pharmacy/index.html` | `Views/Pharmacy/index.cshtml` | `/Pharmacy/index.html` | Preserved | SQL search route | API tested; browser pending | Partial verification |
| Pharmacy | Manage order | `views/Pharmacy/manage-order.html` | `Views/Pharmacy/manage-order.cshtml` | `/Pharmacy/manage-order.html` | Preserved | Pharmacy order API / SQL | Pending | Partial verification |
| User | Order confirmed | `views/Pharmacy/order-confirmed.html` | `Views/Pharmacy/order-confirmed.cshtml` | `/Pharmacy/order-confirmed.html` | Preserved | Pharmacy order read path | Pending | Partial verification |
| User | Pharmacy order | `views/Pharmacy/order.html` | `Views/Pharmacy/order.cshtml` | `/Pharmacy/order.html` | Preserved | Pharmacy service / SQL | API tested; browser pending | Partial verification |
| User | Pharmacy orders | `views/Pharmacy/orders.html` | `Views/Pharmacy/orders.cshtml` | `/Pharmacy/orders.html` | Preserved | Pharmacy service / SQL | Pending | Partial verification |
| User | Pharmacy payment | `views/Pharmacy/payment.html` | `Views/Pharmacy/payment.cshtml` | `/Pharmacy/payment.html` | Preserved | Pending-payment path | Pending | Partial verification |
| Pharmacy | Pharmacy profile | `views/Pharmacy/profile.html` | `Views/Pharmacy/profile.cshtml` | `/Pharmacy/profile.html` | Preserved | Pharmacy profile API / SQL | Pending | Partial verification |
| User | Pharmacy results | `views/Pharmacy/results.html` | `Views/Pharmacy/results.cshtml` | `/Pharmacy/results.html` | Preserved + live Fetch | PharmacySearchService / SQL | API tested; browser pending | Partial verification |
| Pharmacy applicant | Verification | `views/PharmacyVerification/index.html` | `Views/ProfessionalVerification/PharmacyVerification/index.cshtml` | `/PharmacyVerification/index.html` | Preserved | Verification controller | Pending | Partial verification |
| User | Profile | `views/Profile/index.html` | `Views/Profile/index.cshtml` | `/Profile/index.html` | Preserved | User profile API / SQL | Patient browser: authenticated temporary identity and server-backed fields rendered | Partial verification |
| User | Profile payment | `views/Profile/payment.html` | `Views/Profile/payment.cshtml` | `/Profile/payment.html` | Preserved | Existing payment route | Pending | Partial verification |
| Guest/user | Service AI | `views/services/details/ai.html` | `Views/services/details/ai.cshtml` | `/services/details/ai.html` | Preserved | Navigation to AI | Pending | Partial verification |
| Guest/user | Service appointments | `views/services/details/appointments.html` | `Views/services/details/appointments.cshtml` | `/services/details/appointments.html` | Preserved | Navigation to booking | Pending | Partial verification |
| Guest/user | Service elderly | `views/services/details/elderly.html` | `Views/services/details/elderly.cshtml` | `/services/details/elderly.html` | Preserved | Navigation to care | Pending | Partial verification |
| Guest/user | Service medicine | `views/services/details/medicine.html` | `Views/services/details/medicine.cshtml` | `/services/details/medicine.html` | Preserved | Navigation to pharmacy | Pending | Partial verification |
| Guest/user | Service store | `views/services/details/store.html` | `Views/services/details/store.cshtml` | `/services/details/store.html` | Preserved | Navigation to store | Pending | Partial verification |
| Guest/user | Services | `views/services/index.html` | `Views/services/index.cshtml` | `/services/index.html` | Preserved | Navigation page | Pending | Partial verification |
| User | Notifications | `views/shared/notifications.html` | `Views/shared/notifications.cshtml` | `/shared/notifications.html` | Preserved + Fetch operations | User notifications / SQL | API tested; browser pending | Partial verification |
| Guest/user | Store | `views/Store/index.html` | `Views/Store/index.cshtml` | `/Store/index.html` | Preserved | Store catalog / SQL | API tested; browser pending | Partial verification |
| User | Store checkout | `views/Store/Basket/checkout.html` | `Views/Store/Basket/checkout.cshtml` | `/Store/Basket/checkout.html` | Preserved | Store orders / SQL | API tested; browser pending | Partial verification |
| User | Store confirmation | `views/Store/Basket/confirmation.html` | `Views/Store/Basket/confirmation.cshtml` | `/Store/Basket/confirmation.html` | Preserved | Store orders / SQL | Pending | Partial verification |

## Roles and routes

- **Guest:** public landing, services, authentication and discovery pages.
- **Patient (`user`):** profile, appointments, home care, pharmacy ordering/search, store/cart/checkout, notifications, and authenticated AI actions.
- **Doctor, nurse, pharmacy, administrator:** page-level role gates are enforced by `PageController`/role controllers; API endpoints additionally enforce roles where they mutate protected resources.
- **Professional applicants:** Doctor/Nurse/Pharmacy verification routes are served by `ProfessionalVerificationController` and its protected APIs.

## Status counts

| Measure | Count |
|---|---:|
| Original HTML pages | 57 |
| Current Razor views | 58 |
| Mapped original pages | 57 |
| Missing original pages | 0 |
| Static CSS basename gaps | 0 |
| Static JavaScript basename gaps | 0 |
| Pages with live API/SQL evidence in existing integration suite | 16 modules/flows |
| Browser-verified pages in this audit | 0 |
| Browser-verified pages in this audit | 3 (`/Home/Master.html`, authenticated `/Profile/index.html`, authenticated `/Book/index.html`) |
| Isolated Playwright role logins verified | 5 (Patient, Doctor, Nurse, Pharmacy, Admin) |
| Route-smoke-verified original pages | 57 |
| Pages requiring role-authenticated browser verification | 57 |
| Proven migration fixes in this audit | 0 (no missing page was established) |

## Remaining blockers and next work

1. The disposable browser-fixture lifecycle is now available for user, doctor, nurse, pharmacy, administrator, and other-role accounts. Only the patient login/profile/booking browser pass has been completed; the remaining role dashboards and click flows still need actual browser execution. HTTP/API verification is not substituted for a visual or click-flow browser result.
2. The original project has no packaged image, icon, or font assets to migrate; the matching count is therefore zero on both sides.
3. Existing business limitations remain documented in `docs/Backend-Integration-Progress.md`, notably the absence of a prescription approval schema and external payment settlement. They are not represented as completed workflows.
4. `tests/migration-route-smoke.py` is the repeatable non-browser route check for every original page. It accepts expected public success, authentication redirects, and role-forbidden responses, but fails on `404` and `500`.
5. Full role-by-role click-flow verification requires browser logins for the temporary identities created by the fixture suite. The suite deliberately generates random credentials and deletes the accounts before a browser can use them; no permanent or real-user credential was available to type into Edge. The API/SQL suite verifies their authorization and persistence but is not labelled browser verification.
6. **BLOCKED_BY_EXECUTION_ENVIRONMENT — appointment browser transaction:** isolated Playwright is installed and role-login smoke tests passed, but this automation execution wrapper repeatedly returns before the PowerShell appointment runner can surface its persisted JSON/stdout/stderr result. The latest attempt retained fixtures but did not produce a verified appointment result; it must not be counted as a browser booking pass.

### Local persistent appointment execution

Run these commands from the project root in a local PowerShell terminal. They keep the host and fixture process alive independently, persist browser logs/result JSON under `tests/`, and only signal cleanup after inspecting the result:

```powershell
$env:ASPNETCORE_ENVIRONMENT='Testing'
$host = Start-Process dotnet -ArgumentList 'bin/browser-final/CarePlus.Mvc.dll','--urls','http://127.0.0.1:5108' -PassThru
$env:CAREPLUS_TEST_URL='http://127.0.0.1:5108'
$env:CAREPLUS_BROWSER_FIXTURE_FILE=(Join-Path $PWD '.tmp-local-appt-fixture.json')
$fixture = Start-Process python -ArgumentList 'tests/workflow-integration.py' -PassThru -RedirectStandardOutput '.tmp-local-appt.log' -RedirectStandardError '.tmp-local-appt.err'
while (-not (Test-Path $env:CAREPLUS_BROWSER_FIXTURE_FILE)) { Start-Sleep -Milliseconds 500 }
powershell -NoProfile -ExecutionPolicy Bypass -File tests/run-browser-appointment.ps1 -FixtureFile $env:CAREPLUS_BROWSER_FIXTURE_FILE -TimeoutSeconds 120
Get-Content tests/browser-appointment-result.json
New-Item "$env:CAREPLUS_BROWSER_FIXTURE_FILE.complete" -ItemType File -Force
$fixture.WaitForExit(); Stop-Process -Id $host.Id -Force
```

## Regression results (2026-12-01)

| Check | Actual result |
|---|---|
| `dotnet build CarePlus.Mvc.csproj --no-restore -p:UseAppHost=false` | Passed, 0 warnings, 0 errors |
| `tests/migration-route-smoke.py` | Passed: 57 original routes, no 404/500 |
| `tests/native-backend-client.test.mjs` | Passed: 12 Fetch/CSRF/hydration checks |
| Remaining Node regression files | Passed with exit 0: `no-browser-persistence`, `nurse-availability`, `professional-licenses`, and `site-reliability` |
| `tests/BackendChecks` | Passed: 31 native password/validation checks |
| `tests/workflow-integration.py` | Authenticated chat booking/SQL persistence checkpoint passed; disposable multi-role workflow suite executed against `CarePlusSystemDB` |
| Fixture cleanup query | Passed: `RemainingFixtures = 0` |
| Browser fixture lifecycle | Implemented: random credentials in a temporary file, bounded wait, completion signal, and `finally` cleanup |
| Login throttling | Production: 10/IP/15 minutes; temporary `Testing` host: 100/IP/15 minutes for multi-role fixture execution only |
| Independent browser roles | Passed via Playwright: Patient, Doctor, Nurse, Pharmacy, Admin protected pages |

## Finalization update (2026-12-01)

- The final temporary fixture process received its completion signal, completed its `finally` cleanup, and its temporary host and credential-bearing files were removed. Its own live workflow output recorded 111 passing native workflow/security/routing checks, including SQL persistence checkpoints and pharmacy-stock restoration.
- A direct post-cleanup SQL count could not be repeated from this terminal because the local Windows-integrated SQL connection returned `Failed to generate SSPI context`; this is an environment authentication failure, not evidence of remaining fixtures. The fixture suite's successful cleanup output remains the last verified cleanup evidence.
- Final local regression run: `dotnet build CarePlus.Mvc.csproj --no-restore -p:UseAppHost=false` passed with 0 warnings/0 errors; `BackendChecks` passed 31 checks; `native-backend-client.test.mjs` passed 12 checks.
- The isolated Playwright appointment transaction remains **BLOCKED_BY_EXECUTION_ENVIRONMENT**. It was not retried during finalization and is not reported as a completed browser transaction. No real payment was initiated.
