# Contact messages

The public page is `/Contact/index.html`. Administrators can open **Contact messages** in the dashboard sidebar.

## Database setup

Apply `database/Contact-Messages.sql` explicitly to the intended SQL Server database before enabling the page. It creates `ContactMessage` and `ContactReply`, indexes, constraints, and a cascading reply foreign key. It does not modify existing records. The application does not run the script automatically.

## Private replies and publication

Signed-in senders receive an in-app notification and can read replies on Contact Us. Guest replies are sent as plain-text email through the existing `Smtp` configuration. Failed deliveries remain visible to admins and can be retried. Configure SMTP securely using the existing secrets or environment variables.

All submissions start private. Only feedback with explicit consent can be published. An administrator must enter and review an anonymous excerpt, removing identifying and medical information. The public endpoint returns only that excerpt and its publication date. Administrators can hide it at any time.

The contact endpoint uses the existing antiforgery protection, server validation, a honeypot, an IP rate limit, and unique submission IDs. The in-memory rate limiter is per application instance. A multi-instance deployment should also enforce rate limits at the shared gateway.

## Verification

Build with `dotnet build CarePlus.Mvc.csproj --no-restore -p:UseAppHost=false -p:OutputPath=bin/contact-verification/`, then run `python tests/contact-integration.py` with Windows SQL access. The integration script checks the database name before applying the schema and removes only its own disposable test records. It disables SMTP delivery during the test.

Set `CONTACT_BROWSER=1` to additionally check English and Arabic layouts at 375, 768 and 1440 pixels using headless Chrome. Set `CHROME_PATH` if Chrome is installed elsewhere.

## Changed source files

- `Controllers/ContactController.cs`, `Controllers/PageController.cs`, `Program.cs`
- `Models/ContactMessages.cs`, `Data/CarePlusDbContext.Workflows.cs`
- `Services/ContactMessageService.cs`, `Services/UserDataService.cs`
- `database/Contact-Messages.sql`
- `Views/Contact/index.cshtml`, `Views/Admin/ContactMessages/index.cshtml`
- `Views/Nav/index.cshtml`, `wwwroot/Nav/index.html`, `Views/Footer/index.cshtml`, `Views/shared/notifications.cshtml`
- `wwwroot/css/Contact/contact.css`
- `wwwroot/js/controllers/Contact/contact.js`, `wwwroot/js/controllers/Admin/contact-messages.js`, `wwwroot/js/controllers/Admin/admin-nav.js`, `wwwroot/js/controllers/auth.js`
- `wwwroot/js/controllers/shared/backend-client.js`, `wwwroot/js/controllers/shared/i18n.js`, `wwwroot/js/controllers/shared/notifications.js`
- `wwwroot/i18n/en/contact.json`, `wwwroot/i18n/ar/contact.json`, `wwwroot/i18n/en/common.json`, `wwwroot/i18n/ar/common.json`
- `tests/contact-integration.py`, `tests/contact-browser.mjs`, `docs/Contact-Messages.md`
