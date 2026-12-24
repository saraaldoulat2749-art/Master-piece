# Nabda design system audit

## Scope and results

Chrome browser matrix against CarePlusSystemDB_Test, with authenticated test accounts for the five roles. Screenshots were inspected at the top, middle and bottom at widths 1440, 768 and 375, in both themes and languages where supported. Browser checks also exercised theme persistence, home service tabs and specialty selection/hover, store dialogs, notification popovers, the report dialog, form focus and the assistant panel. Screenshots and raw JSON were saved in the local temporary directory during testing.

756 combinations across 63 registered URLs: 750 PASS and 6 BLOCKED. The Arabic-only standalone assistant preview has no English version. Twelve dark-mode care-form contrast findings were corrected and the three care-request routes were rerun across 36 combinations with zero findings. Redirect aliases were verified for their destination markup. Standalone navigation and footer routes render component previews; the integrated components were also inspected on full pages.

## Changes

- `wwwroot/css/shared/nabda-design-system.css` — shared palette, spacing, typography, component sizes, focus and semantic status styles, including dark primary-button contrast.
- `wwwroot/css/shared/nabda-theme.css` — removed duplicate palette definitions, connected aliases to shared tokens and excluded button labels from the care-form text override.
- `Views/shared/_ThemeHead.cshtml` — loads the shared design system with cache versioning and retains early theme initialization.
- `DESIGN-SYSTEM.md` — design rules and reference for future UI work.
- `tests/theme-visual-audit.mjs` — configurable viewport matrix and request-time culture cookies for accurate Razor language testing.
- `docs/design-system-audit.md` — this report.

## Findings

The existing styles used competing page-level colors and dark-theme surface rules. Shared tokens now supply the palette and component defaults. A broad care-form span rule overrode the primary button label. The rule now excludes button descendants. The footer promotion also retained a bright gradient in Dark Mode, so it now uses the shared dark surface and action colors. Existing imagery, hero animation, assistant geometry and business code were retained. Page-specific artwork and component styles remain in place.

## Build and regression

- PASS: dotnet build CarePlus.Mvc.csproj, 0 warnings and 0 errors. MSBuild retried writing an intermediate file due to access denial before succeeding.
- PASS: navbar-counts, no-browser-persistence, nurse-availability, professional-licenses and site-reliability Node tests.
- BLOCKED: ai-search-doctors requires the missing playwright package.
- FAIL: native-backend-client test VM does not provide location, causing ReferenceError in the existing backend client. This unrelated test was left unchanged.

## Browser matrix by URL

| URL | Results |
| --- | --- |
| `/About/Index` | 12 PASS |
| `/Admin/AIServices/Index` | 12 PASS |
| `/Admin/Appointments/Index` | 12 PASS |
| `/Admin/CareRequests/Index` | 12 PASS |
| `/Admin/Commissions/Index` | 12 PASS |
| `/Admin/ContactMessages/Index` | 12 PASS |
| `/Admin/Dashboard/Index` | 12 PASS |
| `/Admin/Doctors/Index` | 12 PASS |
| `/Admin/Nurses/Index` | 12 PASS |
| `/Admin/Orders/Index` | 12 PASS |
| `/Admin/Pharmacies/Index` | 12 PASS |
| `/Admin/Pharmacies/Profile` | 12 PASS |
| `/Admin/Products/Index` | 12 PASS |
| `/Admin/Revenue/Index` | 12 PASS |
| `/Admin/Users/Index` | 12 PASS |
| `/Assistant/Preview` | 6 BLOCKED, 6 PASS |
| `/Auth/ChangePassword` | 12 PASS |
| `/Auth/ForgotPassword` | 12 PASS |
| `/Auth/Login` | 12 PASS |
| `/Auth/Register` | 12 PASS |
| `/CareRequests/HomeCare` | 12 PASS |
| `/CareRequests/HospitalCompanion` | 12 PASS |
| `/CareRequests/Index` | 12 PASS |
| `/CareRequests/SelectNurse` | 12 PASS |
| `/Contact/Index` | 12 PASS |
| `/Doctor/Dashboard/Index` | 12 PASS |
| `/Footer/Index` | 12 PASS |
| `/Home/Index` | 12 PASS |
| `/Home/Master` | 12 PASS |
| `/Nav/Index` | 12 PASS |
| `/Notifications/Index` | 12 PASS |
| `/Nurse/Dashboard/Index` | 12 PASS |
| `/Patient/Appointments/Index` | 12 PASS |
| `/Patient/Appointments/Payment` | 12 PASS |
| `/Patient/Appointments/Review` | 12 PASS |
| `/Patient/Appointments/Success` | 12 PASS |
| `/Patient/Appointments/Time` | 12 PASS |
| `/Patient/Basket/Checkout` | 12 PASS |
| `/Patient/Basket/Confirmation` | 12 PASS |
| `/Patient/Payment/Index` | 12 PASS |
| `/Patient/Payment/Success` | 12 PASS |
| `/Patient/Profile/Index` | 12 PASS |
| `/Patient/Profile/Invoices` | 12 PASS |
| `/Patient/Profile/Payment` | 12 PASS |
| `/Pharmacy/Dashboard/Index` | 12 PASS |
| `/Pharmacy/Medicines/Add` | 12 PASS |
| `/Pharmacy/Orders/Confirmation` | 12 PASS |
| `/Pharmacy/Orders/Create` | 12 PASS |
| `/Pharmacy/Orders/Index` | 12 PASS |
| `/Pharmacy/Orders/Manage` | 12 PASS |
| `/Pharmacy/Payments/Index` | 12 PASS |
| `/Pharmacy/Profile/Index` | 12 PASS |
| `/Pharmacy/Search/Index` | 12 PASS |
| `/Pharmacy/Search/Results` | 12 PASS |
| `/Services/Appointments` | 12 PASS |
| `/Services/Elderly` | 12 PASS |
| `/Services/Index` | 12 PASS |
| `/Services/Medicine` | 12 PASS |
| `/Services/Store` | 12 PASS |
| `/Store/Index` | 12 PASS |
| `/Verification/Doctor` | 12 PASS |
| `/Verification/Nurse` | 12 PASS |
| `/Verification/Pharmacy` | 12 PASS |

## Limitations

The matrix checks rendered pages and selected interactive controls. It does not submit payments, modify existing business records, or exhaust every possible state of every workflow. Test accounts and records determine which populated states are available. The browser contrast scan does not fully assess text over images or gradients, canvas content, native controls, or every hover state. No production database was modified. Existing regression failures are reported above.
