# Role-based Nabda assistant

## Audit and reuse

The project uses ASP.NET Core MVC/Razor, C#, EF Core with SQL Server, cookie authentication and role claims. The existing widget, `AIService`, MedGemma/Ollama client, action registry/executor, confirmation tokens, conversation state/history, medical safety checks, and patient usage/payment services remain in use. Provider actions call the existing appointment, care-request, pharmacy, store and contact services. No separate chatbot or business module was introduced.

The existing patient workflows already cover doctor and pharmacy search, booking, care requests, store/cart/favorites, tracking, image handling and payment. Their existing safeguards remain in place. The new role-specific reads and actions extend that workflow. The widget still uses the existing layout, styles, robot and buttons.

## Role coverage

| Role | Added or extended |
| --- | --- |
| Patient | Personal payment and invoice records and remaining balances, scoped to the signed-in user. Existing patient workflows remain available. |
| Doctor | Own appointments with date/status filters, working hours, available slots, fees, recorded earnings and commissions, notifications and dashboard navigation. Confirmed acceptance, rejection and permitted completion use existing workflow rules. |
| Nurse | Assigned requests with service and authorized location, schedules, selected services and hourly rates, recorded finance, notifications and dashboard navigation. Confirmed status changes use the existing care workflow. |
| Pharmacy | Own inventory and stock filters, orders and delivery details, best-selling medicines from completed orders, recorded finance and notifications. Confirmed status changes use the existing pharmacy workflow. |
| Admin | Platform overview and issues, users and pending applications with document checks, workflow counts, product search and confirmed stock/price/visibility changes, payments and invoices, financial/date-range comparisons, contact counts and draft replies, consent-checked feedback publication/hiding, AI usage and subscriptions, notifications and dashboard links. Draft replies require review and sending through the existing contact workflow. |

Examples include `Show my appointments today`, `اعرض طلبات الرعاية`, `accept it` after a single displayed request, `set product price 123 to 5.50`, and `suggest reply 123`. A mutation requires a separate confirmation. If a choice is ambiguous, provide the record ID.

## Security and data

The backend derives the role from the authenticated account and checks the registry and record ownership. Confirmation tokens bind the user, action and parameters, expire and are consumed once. Existing services enforce workflow transitions and payment requirements. The model can classify only allowlisted read-only sections and cannot execute SQL. Sensitive history remains opt-in. Professional roles do not consume patient AI credits.

The confirmation and transient conversation stores are process-local. Multiple application instances need a shared atomic confirmation store and shared transient state to support seamless continuation. Restarting the app invalidates pending confirmations.

No schema changes or migrations were applied. Integration tests used disposable records in `CarePlusSystemDB_Test` and removed their own fixtures. No production records were used. The test database lacks `AIUsageRequest`, so patient quota/payment-unlock integration checks require the existing paid-usage schema before they can run. The existing test-only script is `database/AI-Paid-Usage.sql`; applying it requires approval.

## Configuration

Use the existing `Ollama:Url` and `Ollama:Model` configuration. The project defaults to `http://localhost:11434/` and `medgemma1.5:4b`. The existing image search and medication reference configuration remains in effect. Configure the existing PayPal and database settings securely for paid access. No credentials were added.

## Verification

- .NET application and checks builds succeeded with zero warnings or errors using separate output folders.
- `HealthcareAgentChecks` passed 60 offline checks.
- `tests/ai-role-integration.py` passed 89 checks against the isolated test database, including role access, ownership, confirmed mutations and replay rejection, actual financial totals, history ownership, navigation and provider failure fallback.
- JavaScript syntax checks passed for the two changed scripts.
- Patient quota integration was skipped because `AIUsageRequest` is absent. Live payment verification, real Ollama/MedGemma answers and image recognition, voice, and visual browser behavior were not verified in this run. The integration host deliberately used an unavailable Ollama endpoint to test failure handling.

## Limitations

- No provider review/rating records were found in the existing schema, so review summaries are unavailable. Notifications are available.
- Nursing requests use the existing Home Nursing Visit and Hospital Companion workflows. No independent clinic-nursing booking workflow was found, and none was created.
- Product creation and full editing remain in the existing admin interface. The assistant supports targeted stock, price and visibility changes.
- Application review shows required-document checks where the existing verification service specifies them. Final approval remains in the admin workflow.
- Natural-language intent recognition and real model response quality need live verification with the configured Ollama model. The deterministic commands work for the tested forms.

## Changed files

- `Controllers/AIController.cs`
- `Program.cs` — higher widget rate limit in the Testing environment only
- `Services/AIActionRegistry.cs`
- `Services/AIActionExecutor.cs`
- `Services/AIActionExecutor.Workspace.cs`
- `Services/AIWorkspaceIntent.cs`
- `Services/AIService.cs`
- `Services/AIService.Workspace.cs`
- `Services/AIConversationState.cs`
- `Services/StoreService.cs`
- `wwwroot/js/controllers/shared/assistant-widget.js`
- `wwwroot/js/controllers/shared/backend-client.js`
- `tests/HealthcareAgentChecks/Program.cs`
- `tests/ai-role-integration.py`
- `docs/AI-Role-Assistant-Report.md`
