# Page and script localization coverage checklist

Generated inventory of all Razor views and browser JavaScript under `wwwroot/js`. `Done` is limited to manually reviewed files, not inferred by the scanner. `Partial` means some i18n markers/helper usage exists. Visual verification is tracked separately.

Generated 2026-12-16. Razor views: 61. Browser JavaScript files: 72.

## Razor views, partials, layouts, and areas

| Area | File | Translation | RTL |
|---|---|---:|---:|
| Admin · Razor page | `Views/Admin/AIServices/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Appointments/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/CareRequests/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Commissions/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Doctors/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/index.cshtml` | Partial | Partial |
| Admin · Razor page | `Views/Admin/Nurses/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Orders/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Pharmacies/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Pharmacies/profile.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Products/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Revenue/index.cshtml` | Not started | Not started |
| Admin · Razor page | `Views/Admin/Users/index.cshtml` | Not started | Not started |
| AI · Razor page | `Views/AI/index.cshtml` | Partial | Partial |
| Appointments · Razor page | `Views/Appointments/index.cshtml` | Done | Done |
| Appointments · Razor page | `Views/Appointments/Payment/index.cshtml` | Done | Done |
| Appointments · Razor page | `Views/Appointments/Review/index.cshtml` | Done | Done |
| Appointments · Razor page | `Views/Appointments/Success/index.cshtml` | Done | Done |
| Appointments · Razor page | `Views/Appointments/Time/index.cshtml` | Done | Done |
| Auth · Razor page | `Views/Auth/change-password.cshtml` | Done | Done |
| Auth · Razor page | `Views/Auth/forgot-password.cshtml` | Done | Done |
| Auth · Razor page | `Views/Auth/login.cshtml` | Done | Done |
| Auth · Razor page | `Views/Auth/register.cshtml` | Done | Done |
| CareRequests · Razor page | `Views/CareRequests/home-care.cshtml` | Partial | Partial |
| CareRequests · Razor page | `Views/CareRequests/hospital-companion.cshtml` | Partial | Partial |
| CareRequests · Razor page | `Views/CareRequests/index.cshtml` | Partial | Partial |
| CareRequests · Razor page | `Views/CareRequests/select-nurse.cshtml` | Partial | Partial |
| Doctor · Razor page | `Views/Doctor/index.cshtml` | Partial | Partial |
| Footer · Razor page | `Views/Footer/index.cshtml` | Done | Done |
| Home · Razor page | `Views/Home/Index.cshtml` | Done | Done |
| Home · Razor page | `Views/Home/Master.cshtml` | Done | Done |
| Nav · Razor page | `Views/Nav/index.cshtml` | Done | Done |
| Nurse · Razor page | `Views/Nurse/index.cshtml` | Partial | Partial |
| Payment · Razor page | `Views/Payment/index.cshtml` | Not started | Not started |
| Payment · Razor page | `Views/Payment/success.cshtml` | Partial | Partial |
| Pharmacy · Razor page | `Views/Pharmacy/add-medicine.cshtml` | Not started | Not started |
| Pharmacy · Razor page | `Views/Pharmacy/dashboard.cshtml` | Partial | Partial |
| Pharmacy · Razor page | `Views/Pharmacy/index.cshtml` | Not started | Not started |
| Pharmacy · Razor page | `Views/Pharmacy/manage-order.cshtml` | Not started | Not started |
| Pharmacy · Razor page | `Views/Pharmacy/order-confirmed.cshtml` | Not started | Not started |
| Pharmacy · Razor page | `Views/Pharmacy/order.cshtml` | Not started | Not started |
| Pharmacy · Razor page | `Views/Pharmacy/orders.cshtml` | Not started | Not started |
| Pharmacy · Razor page | `Views/Pharmacy/payment.cshtml` | Not started | Not started |
| Pharmacy · Razor page | `Views/Pharmacy/profile.cshtml` | Not started | Not started |
| Pharmacy · Razor page | `Views/Pharmacy/results.cshtml` | Not started | Not started |
| ProfessionalVerification · Razor page | `Views/ProfessionalVerification/DoctorVerification/index.cshtml` | Not started | Not started |
| ProfessionalVerification · Razor page | `Views/ProfessionalVerification/NurseVerification/index.cshtml` | Not started | Not started |
| ProfessionalVerification · Razor page | `Views/ProfessionalVerification/PharmacyVerification/index.cshtml` | Not started | Not started |
| Profile · Razor page | `Views/Profile/index.cshtml` | Not started | Not started |
| Profile · Razor page | `Views/Profile/payment.cshtml` | Not started | Not started |
| services · Razor page | `Views/services/details/ai.cshtml` | Done | Done |
| services · Razor page | `Views/services/details/appointments.cshtml` | Done | Done |
| services · Razor page | `Views/services/details/elderly.cshtml` | Done | Done |
| services · Razor page | `Views/services/details/medicine.cshtml` | Done | Done |
| services · Razor page | `Views/services/details/store.cshtml` | Done | Done |
| services · Razor page | `Views/services/index.cshtml` | Done | Done |
| shared · Partial/layout/shared view | `Views/shared/notifications.cshtml` | Done | Done |
| Store · Razor page | `Views/Store/Basket/checkout.cshtml` | Done | Done |
| Store · Razor page | `Views/Store/Basket/confirmation.cshtml` | Done | Done |
| Store · Razor page | `Views/Store/index.cshtml` | Done | Done |
| _ViewImports.cshtml · Razor page | `Views/_ViewImports.cshtml` | Not started | Not started |

## JavaScript with user-facing text or translation hooks

| File | Translation | RTL / mirrored UI |
|---|---:|---:|
| `wwwroot/js/controllers/Admin/admin-nav.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/admin.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/CareRequests/details.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/Commissions/commissions.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/dashboard-ui.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/Doctors/providers.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/Orders/orders.js` | Partial | Partial |
| `wwwroot/js/controllers/Admin/Pharmacies/application-requests.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/Pharmacies/profile.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/Revenue/revenue.js` | Not started | Partial |
| `wwwroot/js/controllers/Admin/review-reason-dialog.js` | Not started | Partial |
| `wwwroot/js/controllers/AI/script.js` | Partial | Partial |
| `wwwroot/js/controllers/auth.js` | Done | Done |
| `wwwroot/js/controllers/Book/Payment/script.js` | Done | Done |
| `wwwroot/js/controllers/Book/Review/script.js` | Done | Done |
| `wwwroot/js/controllers/Book/script.js` | Done | Done |
| `wwwroot/js/controllers/Book/Success/script.js` | Done | Done |
| `wwwroot/js/controllers/Book/Time/script.js` | Done | Done |
| `wwwroot/js/controllers/Doctor/dashboard.js` | Partial | Partial |
| `wwwroot/js/controllers/DoctorVerification/doctor-verification.js` | Not started | Partial |
| `wwwroot/js/controllers/elederly/deposit.js` | Partial | Partial |
| `wwwroot/js/controllers/elederly/nurse-picker.js` | Partial | Partial |
| `wwwroot/js/controllers/elederly/script.js` | Partial | Partial |
| `wwwroot/js/controllers/elederly/select-nurse.js` | Partial | Partial |
| `wwwroot/js/controllers/Home/Master.js` | Done | Done |
| `wwwroot/js/controllers/log in/auth-motion.js` | Done | Done |
| `wwwroot/js/controllers/log in/forgot-password.js` | Done | Done |
| `wwwroot/js/controllers/log in/login.js` | Done | Done |
| `wwwroot/js/controllers/log in/register.js` | Done | Done |
| `wwwroot/js/controllers/Nurse/dashboard.js` | Not started | Partial |
| `wwwroot/js/controllers/Nurse/services.js` | Not started | Partial |
| `wwwroot/js/controllers/NurseVerification/nurse-verification.js` | Not started | Partial |
| `wwwroot/js/controllers/Payment/payment.js` | Partial | Partial |
| `wwwroot/js/controllers/Payment/success.js` | Partial | Partial |
| `wwwroot/js/controllers/Pharmacy/add-medicine.js` | Not started | Partial |
| `wwwroot/js/controllers/Pharmacy/dashboard.js` | Partial | Partial |
| `wwwroot/js/controllers/Pharmacy/manage-order.js` | Not started | Partial |
| `wwwroot/js/controllers/Pharmacy/order-confirmed.js` | Not started | Partial |
| `wwwroot/js/controllers/Pharmacy/order.js` | Not started | Partial |
| `wwwroot/js/controllers/Pharmacy/orders.js` | Not started | Partial |
| `wwwroot/js/controllers/Pharmacy/payment.js` | Not started | Partial |
| `wwwroot/js/controllers/Pharmacy/profile.js` | Not started | Partial |
| `wwwroot/js/controllers/Pharmacy/results.js` | Not started | Partial |
| `wwwroot/js/controllers/Pharmacy/script.js` | Not started | Partial |
| `wwwroot/js/controllers/PharmacyVerification/pharmacy-verification.js` | Not started | Partial |
| `wwwroot/js/controllers/Profile/payment.js` | Not started | Partial |
| `wwwroot/js/controllers/Profile/profile.js` | Not started | Partial |
| `wwwroot/js/controllers/services/details/detail.js` | Done | Done |
| `wwwroot/js/controllers/shared/account-dashboard-theme.js` | Not started | Partial |
| `wwwroot/js/controllers/shared/backend-client.js` | Partial | Partial |
| `wwwroot/js/controllers/shared/compact-tables.js` | Partial | Partial |
| `wwwroot/js/controllers/shared/delete-dialog.js` | Partial | Partial |
| `wwwroot/js/controllers/shared/filter-toggle.js` | Partial | Partial |
| `wwwroot/js/controllers/shared/i18n.js` | Partial | Partial |
| `wwwroot/js/controllers/shared/license-renewal-ui.js` | Not started | Partial |
| `wwwroot/js/controllers/shared/notifications.js` | Done | Done |
| `wwwroot/js/controllers/shared/paypal-payments.js` | Partial | Partial |
| `wwwroot/js/controllers/shared/professional-form-feedback.js` | Partial | Partial |
| `wwwroot/js/controllers/shared/profile-documents.js` | Not started | Partial |
| `wwwroot/js/controllers/shared/search-toggle.js` | Not started | Partial |
| `wwwroot/js/controllers/Store/Basket/checkout.js` | Done | Done |
| `wwwroot/js/controllers/Store/script.js` | Done | Done |
| `wwwroot/js/models/doctor-documents.js` | Not started | Partial |

JavaScript files without the common dynamic-text patterns above: 9. They still require review for user-facing strings assembled through other APIs.

## Coverage by feature

| Feature / area | Files | Current state |
|---|---:|---|
| AI | 1 | Partial |
| Admin | 13 | Partial |
| Appointments | 5 | Not started |
| Auth | 4 | Not started |
| CareRequests | 4 | Partial |
| Doctor | 1 | Partial |
| Footer | 1 | Not started |
| Home | 2 | Not started |
| Nav | 1 | Not started |
| Nurse | 1 | Partial |
| Payment | 2 | Partial |
| Pharmacy | 10 | Partial |
| ProfessionalVerification | 3 | Not started |
| Profile | 2 | Not started |
| Store | 3 | Not started |
| _ViewImports.cshtml | 1 | Not started |
| services | 6 | Not started |
| shared | 1 | Not started |
| wwwroot/js/controllers | 65 | Partial |
| wwwroot/js/models | 7 | Partial |

## Additional user-facing surfaces

| Surface | Translation | RTL / locale |
|---|---:|---:|
| Email templates and account lifecycle messages in `Services/AccountService.cs` | Partial | Not applicable |
| API error prose and validation strings in `Resources/Localization/SharedResource*.resx` | Partial | Not applicable |
| Notifications rendered by `wwwroot/js/controllers/shared/notifications.js` | Partial | Partial |
| Browser titles and meta descriptions | Partial | Not applicable |
| Database-backed names such as providers, products, and service areas | Not started | Not applicable |
| Runtime navbar fragment in `wwwroot/Nav/index.html` | Done | Done · shared responsive rules |

## Nine JavaScript files missed by the original scan

| File | Manual review result |
|---|---|
| `wwwroot/js/controllers/Footer/footer.js` | Done |
| `wwwroot/js/controllers/Home/faq.js` | Done |
| `wwwroot/js/controllers/Home/Master.js` | Done |
| `wwwroot/js/controllers/services/script.js` | Done |
| `wwwroot/js/models/page-state.js` | Partial · backend error copy awaits batch 9 |
| `wwwroot/js/models/careplus-clinic.js` | Partial · API errors and shared backend text await batch 9 |
| `wwwroot/js/models/careplus-data.js` | Partial · API error copy awaits batch 9 |
| `wwwroot/js/models/careplus-pharmacy.js` | Partial · pharmacy errors await batch 5 / 9 |
| `wwwroot/js/models/nurse-availability.js` | Partial · schedule message awaits batch 7 |
| `wwwroot/js/models/professional-licenses.js` | Partial · verification errors await batch 7 / 9 |

## Completion notes

- No page is marked Done solely because a language toggle exists.
- API values, enum/status codes, property names, and request data must remain stable while only human-readable text is localized.
- Email templates, notifications, validation messages, API error prose, titles/meta, alt text, dynamic JS strings, RTL table/form/dialog layouts, and live checks at 375px, 768px, and 1440px are separate coverage obligations.
- No database migration is included. Any localized database-content schema remains a proposal pending approval.
