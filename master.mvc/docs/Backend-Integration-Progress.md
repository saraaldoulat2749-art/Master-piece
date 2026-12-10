# CarePlus Frontend-to-Backend Integration Progress

## Current scope and method

- Existing ASP.NET Core MVC application, EF Core, and `CarePlusSystemDB` are retained. No migration, reset, or destructive schema change was applied.
- Every write listed as verified below uses the existing controller/service boundary and antiforgery-aware `CarePlusApi.request` transport.
- Live tests use randomly named `native-*` fixture users/providers and remove them in the test cleanup block.

## Verified integrations in this continuation

| Feature | Frontend path | Backend path | Result |
|---|---|---|---|
| Pharmacy search | `Pharmacy/results.js` | `PharmacySearchService` → EF Core | Server-side stock, price, expiry, area, partial/comma search, and Panadol/Paracetamol aliases. API + AI checked live. |
| Pharmacy results UI | `Pharmacy/results.cshtml` | `/api/pharmacy/search` | Loading, error, empty, card, current-price/quantity and valid order link states implemented. No image/hours field exists in schema, so none is fabricated. |
| AI pharmacy lookup | `AI/script.js` | `AIService` → `AIActionExecutor` → `PharmacySearchService` | Targeted Arabic/English pharmacy lookups show inventory cards and a constrained internal link. |
| Notifications | `shared/notifications.js` | `UserCycleController` → SQL | Individual read existed; added mark-all-read and owner-scoped delete, then refreshes the shared client store. |

## Existing module status found during audit

| Module | Existing integration evidence | Status / remaining verification |
|---|---|---|
| Authentication and registration | `auth.js` calls `/api/auth/*`; native account service hashes passwords | Existing flow; full browser form pass pending. |
| Profile | `CarePlusData.update(users)` routes to `/api/user/profile` | Existing native path; full field/browser audit pending. |
| Doctors and appointments | appointments controller/service, availability endpoint, AI workflow | SQL integration previously covered; browser click verification pending. |
| Pharmacy ordering | order page + `PharmacyService` | Existing server stock/FEFO validation; prescription rule source absent in schema, so AI order remains fail-closed. |
| Home care | care request controller/service | Existing API integration; browser coverage pending. |
| Store/cart/checkout | store endpoints plus shared saved state | Existing service paths; full per-control browser coverage pending. |
| Admin / doctor / nurse dashboards | role-specific controllers and shared bootstrap data | Functional paths exist; full privileged browser audit pending. |
| Payments | existing pending-order workflows only | No external payment service is integrated or claimed as paid. |

## Root causes fixed

1. Pharmacy search performed only client-side filtering of the bootstrap payload.
2. It called an undefined `CarePlusPharmacy.isExpired` helper.
3. It treated `Panadol` and `Paracetamol` as unrelated literal strings.
4. Notification UI exposed mark-all and delete controls without matching server operations.

## Modified files in this continuation

- `DTOs/PharmacySearch.cs`
- `Services/PharmacySearchService.cs`
- `Controllers/PharmacyController.cs`
- `Controllers/UserCycleController.cs`
- `Services/AIActionExecutor.cs`
- `Services/AIService.cs`
- `Program.cs`
- `Views/Pharmacy/results.cshtml`
- `wwwroot/js/controllers/Pharmacy/results.js`
- `wwwroot/js/controllers/AI/script.js`
- `wwwroot/js/controllers/shared/notifications.js`
- `wwwroot/js/models/careplus-data.js`
- `wwwroot/js/models/careplus-pharmacy.js`
- `tests/workflow-integration.py`

## Honest blockers

- The current `Medicine`/pharmacy schema has no prescription-requirement or pharmacist-approval workflow. Ordering cannot safely determine eligibility for prescription medications; the AI order action remains blocked rather than bypassing that restriction.
- Pharmacy images and opening-hours fields do not exist in the current database schema.
- A full browser run needs a disposable authenticated browser session. HTTP/SQL integration is available and used; browser session automation has not been represented as completed where unavailable.

## Latest verification evidence

- `dotnet build CarePlus.Mvc.csproj --no-restore -p:UseAppHost=false`: passed with 0 warnings and 0 errors.
- `node --check` passed for pharmacy results, AI chat, notifications, and shared data scripts; `tests/native-backend-client.test.mjs`: 12 checks passed.
- `tests/workflow-integration.py` ran against a temporary local host connected to `CarePlusSystemDB`. It exercised authenticated API/AI pharmacy search, appointment, home-care, store, ownership, CSRF, and the new notification read-all/delete operations. The process exited successfully; fixture cleanup was independently checked: `remaining-native-fixtures=0`.

- The live verification launcher was corrected to test TCP readiness instead of assuming a nonexistent `/health` endpoint. The application listened successfully on `http://127.0.0.1:5098`, then `tests/workflow-integration.py` completed successfully against `CarePlusSystemDB` with authenticated chat booking, SQL persistence, bootstrap visibility, reschedule/cancel, and duplicate-confirmation rejection.
# Latest implementation update

- **Pharmacy area matching:** corrected the SQL-backed search so a selected area matches both legacy city-only addresses (for example, `Zarqa`) and the city suffix of real stored addresses (for example, `Abdoun, Zahran Street, Amman`). The database has no separate normalized city column, so the server applies this constrained suffix match rather than altering existing data.
- **Pharmacy client helpers:** restored the missing `CarePlusPharmacy.currentCustomer()` and `CarePlusPharmacy.isExpired()` exports used by existing order/dashboard pages. They derive identity from the authenticated server account and reject expired inventory without local mock data.
- **Order path verified by inspection:** pharmacy pages create and update orders through `CarePlusData`; `WorkflowRecordsService` routes `orders` to `PharmacyService.CreateOrderAsync` / `ChangeOrderAsync`. This is the same SQL-backed, server-authorized workflow used by `/api/pharmacy/orders`; no separate browser-side order store is used.

