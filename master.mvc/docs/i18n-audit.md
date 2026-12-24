# Arabic and English i18n audit

## Stack and current state

- ASP.NET Core MVC on .NET 10, Razor views, a catch-all `PageController`, and separate API controllers.
- SQL Server through EF Core. The browser layer is 71 hand-written JavaScript files and 68 CSS files. The app loads its page scripts through a custom `application/careplus-script` loader in `wwwroot/js/controllers/shared/backend-client.js`.
- No RequestLocalization, `IStringLocalizer`, i18next, translation resources, locale cookie, or general RTL foundation was found. The 60 Razor views and standalone payment-return and navigation HTML default to `lang=en`. One existing Arabic/English mixture is in the care-request validation response, and the backend has an Arabic specialty helper. Several user-facing strings are embedded in API errors and dynamically built JS dialogs/toasts.
- SMTP mail is composed by services rather than stored in a dedicated template folder. API errors are currently mostly English strings returned from controllers/services. Database content includes doctor/provider profile fields, specialties, pharmacies, medicines, store products/categories, and service names/descriptions.

## Page inventory (60 Razor views)

- Admin (13): `Admin/index`, `Admin/AIServices/index`, `Admin/Appointments/index`, `Admin/CareRequests/index`, `Admin/Commissions/index`, `Admin/Doctors/index`, `Admin/Nurses/index`, `Admin/Orders/index`, `Admin/Pharmacies/index`, `Admin/Pharmacies/profile`, `Admin/Products/index`, `Admin/Revenue/index`, `Admin/Users/index`.
- Public AI (1): `AI/index`.
- Appointments (5): `Appointments/index`, `Appointments/Payment/index`, `Appointments/Review/index`, `Appointments/Success/index`, `Appointments/Time/index`.
- Authentication (4): `Auth/login`, `Auth/register`, `Auth/forgot-password`, `Auth/change-password`.
- Care requests (4): `CareRequests/index`, `CareRequests/select-nurse`, `CareRequests/home-care`, `CareRequests/hospital-companion`.
- Professional portals (12): `Doctor/index`, `Nurse/index`, `Pharmacy/dashboard`, `Pharmacy/index`, `Pharmacy/add-medicine`, `Pharmacy/manage-order`, `Pharmacy/order-confirmed`, `Pharmacy/order`, `Pharmacy/orders`, `Pharmacy/payment`, `Pharmacy/profile`, `Pharmacy/results`.
- Verification (3): `ProfessionalVerification/DoctorVerification/index`, `ProfessionalVerification/NurseVerification/index`, `ProfessionalVerification/PharmacyVerification/index`.
- Profile and payment (4): `Profile/index`, `Profile/payment`, `Payment/index`, `Payment/success`.
- Public site/shared (11): `Home/Index`, `Home/Master`, `Nav/index`, `Footer/index`, `services/index`, `services/details/ai`, `services/details/appointments`, `services/details/elderly`, `services/details/medicine`, `services/details/store`, `shared/notifications`.
- Store (3): `Store/index`, `Store/Basket/checkout`, `Store/Basket/confirmation`.

The inventory above is grouped by feature; exact view files are under `Views/`. Shared navigation and footer fragments are fetched into many pages. Sidebars, order/appointment dialogs, notifications, empty states, status badges, toasts, loading states, form errors, and confirmation prompts are generated inside feature JavaScript and are part of the translation surface too.

## API and email surface

Controllers expose auth/account lifecycle, admin, AI, appointments, care requests, doctors, nurses, PayPal payments, pharmacy, professional verification, user state/notifications, and store catalog/orders routes. Localize only response text and validation detail. Do not translate stable codes, enum/status values, or API property names because they are consumed by application logic.

Password recovery, registration/verification, and account notices are composed through `AccountService`, `AccountStateService`, `AdminAccountsService`, `ProfessionalVerificationService`, and `Services/SmtpEmailSender.cs`. These need localized subject/body templates based on the recipient's saved/request culture.

## Data and migration proposal

Keep current database values intact. For translatable catalog/provider data, add a child translation table keyed by entity type, entity id, language code, and field key, with the translated value and a unique constraint on that key. Fall back to the current English database column when a translation is absent. Do not run a migration until explicitly approved.

## Implementation plan

1. Use ASP.NET Core RequestLocalization and resource localizers for Razor/server errors and i18next with feature namespaces for browser-generated UI. Persist locale in the ASP.NET culture cookie and browser preference. Set `lang` and `dir` before page paint.
2. Add a responsive language switcher to the shared navbar and dashboard navigation; switch language without navigating away or clearing form/cart state.
3. Translate shared UI, each page feature, JS-generated dialogs/toasts, server validation/errors, email templates, titles/meta, and alt text. Add Arabic logical-property overrides, Cairo/IBM Plex Sans Arabic, correct bidi isolation, and directional icon handling.
4. Add an automated parity check for en/ar keys, then run build, lint/syntax checks, and existing tests. Audit remaining hard-coded visible strings. No schema migration will be run.

## Review items

- The AI assistant already has health-safety behavior. Arabic answers must preserve the existing disclaimer and must continue to avoid diagnosis/treatment claims. Medical disclaimer wording should receive a clinical-language review.
- Existing legal terms, consent language, password/email wording, and payment descriptions need product/legal review after translation.
- The project currently has numerous unrelated, uncommitted workspace changes on `main`. Work is now on `codex/bilingual-i18n`; those existing changes were preserved and will not be stashed or folded into commits.

## Implementation status

- Added ASP.NET Core RequestLocalization for `en` and `ar`, localized resources for several shared API errors, a browser i18next setup, a saved language preference, initial `lang`/`dir` before page paint, an English fallback, and a development missing-key warning.
- Added per-feature `en`/`ar` JSON resources and a key parity/reference checker. Common exact-match labels and statuses are translated when encountered in legacy markup. The navbar gets an in-place language switcher, and the AI suggested prompts change language with it.
- Added IBM Plex Sans Arabic font assets, RTL typography and bidi rules, and basic directional icon mirroring. The existing AI prompt already instructs the assistant to respond in the user's language and retains its safety constraints.
- Explicitly tagged content currently includes the shared navigation and footer, the home hero/about/services/FAQ sections, login and password-recovery surfaces, the AI assistant's main controls and suggested prompts, appointment date/time selection, store checkout headings, and portions of the admin and provider dashboards.
- The migration proposal above remains unimplemented. No database migration was run.

## Remaining work and verification limits

- This is not yet a complete translation of all pages. Many view strings, dynamic JavaScript dialogs/toasts, error and validation responses, notifications, email bodies, titles/meta descriptions, and alt text still need review and translation. Empty states and service-specific content need a page-by-page audit.
- Localized date/number/currency helpers and Arabic search normalization are available in the browser helper but have not been wired into every existing formatter and search/filter implementation. Existing styles still contain physical left/right properties that need a full RTL layout audit.
- `npm run i18n:check` verifies locale file/key parity and keys referenced by tagged markup. The .NET build succeeded with zero errors and one nullable warning in `Services/AIActionExecutor.cs`. `tests/AIPaidUsageChecks` passed all 20 checks. `tests/BackendChecks` could not compile because its existing `JoPaccChecks.cs` refers to `JoPaccOptions`, `JoPaccPaymentService`, and `SandboxCheckoutService`, which are not defined in the checked-out source. No visual cross-device run or full existing test suite was completed.
- No commit was made because the working tree already contained numerous unrelated uncommitted edits, including edits in files needed for this work. Committing them together would bundle user changes unrelated to i18n.

## Continuation status, 2026-12-16

- Further localized the public services and registration/change-password UI, booking area and time selection, doctor/profile labels in the booking flow, notification rendering and notification timestamps, and selected store/pharmacy/provider search paths. Booking option values and request parameters remain English/stable while the visible labels switch language.
- Added Arabic normalization for alef variants, ta marbuta, alif maqsura, diacritics, and tatweel to the shared search matcher. It is wired into the store, pharmacy, admin order, and doctor appointment search paths. Other search inputs still need wiring.
- Added a generated page/script checklist at `docs/i18n-coverage-checklist.md` and its inventory script at `scripts/generate-i18n-checklist.mjs`. It inventories 61 Razor files and 72 browser JavaScript files. It marks partial work conservatively. This inventory shows extensive unfinished page and RTL coverage.
- Verification in this continuation passed `npm run i18n:check`, syntax checks for the edited browser scripts, the app .NET build using a separate output folder, and all 20 `AIPaidUsageChecks`. The normal build output was locked by the already-running Visual Studio app, so the successful build used `.tmp/i18n-build-final/`. One existing CS8602 warning remains in `Services/AIActionExecutor.cs`.
- `BackendChecks` still cannot compile. `JoPaccChecks.cs` is tracked and first appears in commit `77922ac`; the available branch list contains only `codex/bilingual-i18n`, `main`, and `origin/main`, all at that commit. No `JoPaccOptions`, `JoPaccPaymentService`, or `SandboxCheckoutService` source exists in the current tree or the history visible on those refs. The same check file also expects an older `FinancialProjectionService` constructor signature. No stubs were added and no test was deleted.
- The app was visually observed in English on a desktop browser at approximately 1366×768. The browser integration could not provide controlled 375px, 768px, and 1440px viewports, nor a verified Arabic pass. The app served the home content even when opened at the booking URL, so this is not route-by-route coverage. No page has been marked fully verified.
- At the start of this continuation, the branch was already dirty. The captured snapshot showed 638 tracked modified/deleted paths and a very large untracked set, mostly generated and dependency output. The exact complete pre-continuation filename list was not saved. The current status has 640 tracked modified/deleted paths and 951 status entries with untracked directories collapsed. The continuation's direct source changes include `wwwroot/js/controllers/shared/i18n.js`, `wwwroot/js/controllers/shared/notifications.js`, the store/pharmacy/admin-orders/doctor and booking scripts, both common and appointments locale files, the two appointment entry/time/review Razor views, and the checklist script/output. Earlier i18n work and unrelated user edits remain mixed in the dirty worktree.
- No migration or commit was run. Proposed localization schema remains a child translation table keyed by entity type, entity id, language, and field key, with fallback to existing text. Suggested commit split is one carefully reviewed commit for the pre-existing user changes, followed by a separate i18n commit using selective staging for shared files. Approval is still needed before either commit.
- Further translated static text and browser-generated product/cart/search UI in the public store and checkout/confirmation views. Currency formatting now uses `Intl.NumberFormat` for JOD and refreshes store-rendered labels after an in-place language change. Dynamic catalog names/descriptions/categories remain in their existing language pending an approved data design.
- Regenerated the checklist after these edits. It lists 61 Razor views with 19 Partial and 42 Not started. Of 72 browser JavaScript files, 63 matched the inventory's user-facing-text patterns. Among those, 11 are Partial and 52 are Not started. The other 9 still require manual review. None is marked Done because the checklist's completion criterion includes full content and RTL review.
- Final verification passed the `npm run i18n:check` parity check and the web application build to `.tmp/i18n-final3/`. A direct run of the existing AI paid-usage test assembly passed 20 checks. The PayPal transport checks passed before its optional live SQL check failed because the SQL Server connection requires encryption unavailable on this machine. Running the test project normally also hit the already-running `CarePlus.Mvc.exe` file lock. The earlier desktop-only visual observation remains the only browser check.
