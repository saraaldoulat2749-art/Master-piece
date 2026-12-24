# Dark mode audit

## Scope and results

Chrome was run against the MVC test host with CarePlusSystemDB_Test. Each listed route was visited in light and dark themes, English and Arabic, at 1440px and 375px. The test checks route rendering, theme and language, and scans computed dark backgrounds and text contrast. This is an automated visual heuristic, not a complete WCAG certification.

Full run: 500 PASS, 0 FAIL, 4 BLOCKED out of 504 combinations. The standalone robot preview is Arabic-only; its four English combinations are blocked. A decorative Services wave remains a translucent accent. Existing images and SVG artwork are excluded from background scanning.

The browser also verified theme persistence across navigation, all four How Nabda Works tabs, specialty selection, cart and product dialogs, focused form controls, dashboard notification popovers, the admin report dialog, and the assistant panel in all five roles. A separate targeted run verified desktop specialty hover in both languages.

Some registered compatibility routes redirect. Their source markup and destination were checked. Professional verification pages used temporary draft tokens; test accounts were removed afterward.

## Route results

| Route | Result |
| --- | --- |
| /About/Index | 8 PASS |
| /Admin/AIServices/Index | 8 PASS; redirects to /Admin/Dashboard/Index |
| /Admin/Appointments/Index | 8 PASS |
| /Admin/CareRequests/Index | 8 PASS |
| /Admin/Commissions/Index | 8 PASS |
| /Admin/ContactMessages/Index | 8 PASS |
| /Admin/Dashboard/Index | 8 PASS |
| /Admin/Doctors/Index | 8 PASS |
| /Admin/Nurses/Index | 8 PASS |
| /Admin/Orders/Index | 8 PASS |
| /Admin/Pharmacies/Index | 8 PASS |
| /Admin/Pharmacies/Profile | 8 PASS |
| /Admin/Products/Index | 8 PASS |
| /Admin/Revenue/Index | 8 PASS |
| /Admin/Users/Index | 8 PASS |
| /Assistant/Preview | 4 PASS / 4 BLOCKED (English preview) |
| /Auth/ChangePassword | 8 PASS |
| /Auth/ForgotPassword | 8 PASS |
| /Auth/Login | 8 PASS |
| /Auth/Register | 8 PASS |
| /CareRequests/HomeCare | 8 PASS |
| /CareRequests/HospitalCompanion | 8 PASS |
| /CareRequests/Index | 8 PASS |
| /CareRequests/SelectNurse | 8 PASS |
| /Contact/Index | 8 PASS |
| /Doctor/Dashboard/Index | 8 PASS |
| /Footer/Index | 8 PASS |
| /Home/Index | 8 PASS |
| /Home/Master | 8 PASS |
| /Nav/Index | 8 PASS |
| /Notifications/Index | 8 PASS |
| /Nurse/Dashboard/Index | 8 PASS |
| /Patient/Appointments/Index | 8 PASS |
| /Patient/Appointments/Payment | 8 PASS |
| /Patient/Appointments/Review | 8 PASS |
| /Patient/Appointments/Success | 8 PASS |
| /Patient/Appointments/Time | 8 PASS |
| /Patient/Basket/Checkout | 8 PASS |
| /Patient/Basket/Confirmation | 8 PASS |
| /Patient/Payment/Index | 8 PASS |
| /Patient/Payment/Success | 8 PASS |
| /Patient/Profile/Index | 8 PASS |
| /Patient/Profile/Invoices | 8 PASS; redirects to /Patient/Profile/Index |
| /Patient/Profile/Payment | 8 PASS |
| /Pharmacy/Dashboard/Index | 8 PASS |
| /Pharmacy/Medicines/Add | 8 PASS |
| /Pharmacy/Orders/Confirmation | 8 PASS |
| /Pharmacy/Orders/Create | 8 PASS |
| /Pharmacy/Orders/Index | 8 PASS; redirects to /Patient/Profile/Index |
| /Pharmacy/Orders/Manage | 8 PASS |
| /Pharmacy/Payments/Index | 8 PASS |
| /Pharmacy/Profile/Index | 8 PASS |
| /Pharmacy/Search/Index | 8 PASS |
| /Pharmacy/Search/Results | 8 PASS |
| /Services/Appointments | 8 PASS |
| /Services/Elderly | 8 PASS |
| /Services/Index | 8 PASS |
| /Services/Medicine | 8 PASS |
| /Services/Store | 8 PASS |
| /Store/Index | 8 PASS |
| /Verification/Doctor | 8 PASS |
| /Verification/Nurse | 8 PASS |
| /Verification/Pharmacy | 8 PASS |

## Visual re-audit

Chrome viewport screenshots were captured at the top, middle and bottom of each rendered route in both themes and languages at 1440px and 375px. The screenshots were reviewed in contact sheets, including RTL views. Three compatibility routes redirect and were checked for their expected destinations. The Arabic-only preview cannot be verified in English.

The post-fix matrix recorded 500 PASS, 0 FAIL and 4 BLOCKED across 63 routes. Desktop and mobile screenshot contact sheets were reviewed for all rendered routes. A subsequent targeted run corrected the Services wave gradient and verified all eight combinations with no computed-style findings. Theme persistence, home service tabs and specialty hover, cart and product dialogs, dashboard notifications, assistant panels and the admin report dialog were also exercised. Test identities and onboarding fixtures were created in the test database and removed afterward.

## Root causes and fixes

- A full-width pseudo-element in the elderly-care hero retained its light gradient. Its background and heading accent now use theme-aware variables.
- The profile decoration used opaque white radial gradients. Its dark palette now uses subtle translucent accents.
- Financial chart SVG labels, points and grid lines used fixed light-theme colors. They now use shared chart tokens, as do the admin and AI-service chart surfaces.
- Shared icon styling also targeted text-only order labels, creating wide colored strips. Those labels no longer receive icon backgrounds.
- Authentication shell overrides hid the existing animated backgrounds. The shell retains its original artwork while the form surfaces switch themes.
- Generic button styling overrode finance button variants. The variants now use the shared theme tokens.
- The Services wave had a later hardcoded light gradient that overrode its earlier definition. Both definitions now use theme-aware colors.

The post-fix matrix flagged the translucent Services wave, which was corrected and retested separately. The scan reported no large light surfaces or low-contrast text findings. Artwork, embedded images and SVGs are not comprehensively covered by that heuristic, so screenshots and targeted chart checks supplemented it. The standalone Footer and Nav routes render component previews; their integrated appearances were also inspected. Empty and unavailable states were checked where fixture data was absent, and populated variants of every possible record were not covered.

## Changed files

- wwwroot/css/shared/nabda-theme.css — dark-only surface and contrast corrections.
- wwwroot/css/elederly/style.css — theme-aware care hero and accent.
- wwwroot/css/Services/style.css — theme-aware decorative wave colors.
- wwwroot/css/Profile/profile.css — theme-aware profile decoration and icon colors.
- wwwroot/css/Admin/Revenue/revenue.css — finance surfaces, controls and chart colors.
- wwwroot/css/Admin/theme.css — shared admin chart colors.
- wwwroot/css/Admin/AIServices/ai-services.css — AI-service chart colors.
- tests/theme-integration.py — temporary test identities and verification fixtures with cleanup.
- tests/theme-visual-audit.mjs — browser matrix, component checks, contrast scan and hover test.
- docs/dark-mode-audit.md — this report.

## Build

PASS: dotnet build CarePlus.Mvc.csproj -o <temporary build directory> --nologo. 0 warnings, 0 errors.

No production database, controllers, routes, authentication, payment logic, or page layouts were changed for this audit.
