# MVC navigation audit

## Cause and changes

The application retained HTML-style links from its earlier navigation scheme. The old page controllers accepted paths ending in `.html` and selected a Razor view from the path. Links in views, scripts, notifications and service-generated URLs continued to emit that format. Static file handling also allowed the old navigation fragment to be served directly.

Page requests now use conventional MVC area, controller and action routes. For example, `/Admin/ContactMessages/Index` renders `Views/Admin/ContactMessages/index.cshtml`. The inventory in `Routing/page-routes.json` lists the 63 page routes and their 174 former URLs. `Controllers/Pages/RazorPages.generated.cs` contains the corresponding typed actions. Edit the inventory in `scripts/generate-page-routes.py` and run that script to regenerate the controller and JSON files.

Known legacy page URLs receive a local 302 redirect for GET and HEAD requests. Query strings are retained. The allowlist runs before static file handling and excludes assets and the PayPal return callback. Relative asset resolution is preserved with a base URL in the affected views. Existing in-page dashboard tabs remain in place. API routes, payment callbacks, database logic and visual styling were left unchanged.

`docs/mvc-routing-files.txt` lists the source files changed, added or removed. The two removed controllers are `Controllers/HomeController.cs` and `Controllers/PageController.cs`. The migration script in `scripts/migrate-page-links.py` records the one-time link conversion.

## Verification

- The .NET verification build succeeded without errors or warnings.
- The isolated test database integration run passed 1,231 checks covering 63 MVC pages, five roles, 203 assets, legacy redirects, authorization responses, the API and the PayPal return page.
- JavaScript syntax checks passed for the controller scripts, the document model and the browser test.
- Chrome navigation passed for the public navbar, authentication, patient profile, doctor and nurse sidebars, pharmacy orders and profile, and the admin contact page. The browser run used synthetic bootstrap data after the real bootstrap failure described below.
- Real account bootstrap requests returned HTTP 503 for all five test roles. A read-only SQL check confirmed that the existing query references `dbo.PharmacyMedicine.Category`, which is absent from the test database. This pre-existing database issue was left unchanged.

The Chrome test can use synthetic bootstrap data to verify navigation independently of that failure. This verifies real MVC pages and authentication with test accounts, but does not verify live account data rendering. Set `MVC_BROWSER_TEST=1` for the browser test, or additionally set `MVC_BROWSER_MOCK_BOOTSTRAP=1` for the isolated navigation check. Set `MVC_BROWSER_ONLY=1` to skip the HTTP matrix during browser-only runs. The test uses `CarePlusSystemDB_Test` and removes only the accounts it creates. Build the verification output first as described in the integration test file.

```powershell
dotnet build CarePlus.Mvc.csproj --no-restore -v:q -p:UseAppHost=false -p:OutputPath=bin/mvc-routing-verification/
python tests/mvc-navigation-integration.py
$env:MVC_BROWSER_TEST = '1'
$env:MVC_BROWSER_MOCK_BOOTSTRAP = '1'
python tests/mvc-navigation-integration.py
```
