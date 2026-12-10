# Document and notification verification — 2026-12-02

Application tested with isolated Testing hosts connected to CarePlusSystemDB. No production payments were attempted.

## Passed

- Playwright image decoding for newly uploaded PNG, JPG and JPEG, plus disposable fixtures using the legacy storage format without sidecar metadata.
- PDF, PNG, JPG and JPEG authenticated preview response MIME types, inline disposition, download filenames (including Arabic and spaces), extensions and byte-for-byte download equality.
- Anonymous document requests rejected. Legacy test filenames recovered from professional application metadata; real users' files were not modified.
- Actual native workflows produced SQL notifications for doctor appointment requests, nurse care requests, pharmacy orders, patient status updates and store creation/cancellation.
- Retried terminal store/pharmacy cancellations were rejected and did not increase notification counts.
- Existing five-role browser checks cover notification polling, read/read-all, reload persistence and cross-user deletion rejection; actual professional submission notifications and click navigation were verified in the preceding targeted run.
- Final build: zero warnings and zero errors.
- Final SQL query: RemainingFixtures=0 for native workflow and document-format test users. Failed-test orphan accounts 3074/3075 and their files were explicitly cleaned after their exact test identities were checked.

## Blocked or not established

- Visual native PDF rendering: headless Chromium downloads PDF despite correct inline headers. Isolated headed Chromium failed to launch with `browserType.launch: spawn UNKNOWN`. PDF byte/header/download assertions passed; a rendered PDF screenshot was not obtained.
- Payment-success notifications cannot be tested through a normal application payment workflow: there is no authorized payment settlement endpoint/provider in the existing controllers. Pending orders were not labelled paid and no successful payment was fabricated.
- General create-request idempotency is not established. Terminal-transition replay is covered; replaying a new checkout without an idempotency key is not proven safe. The reschedule no-change guard builds successfully but has not received a dedicated live rerun.
- Image legacy coverage uses isolated old-format fixtures, not modifications of existing user files. Authenticated cross-owner document denial was not separately exercised in this run; the existing owner/admin endpoint restriction remains in place.

## Scripts

- tests/document-formats-live.mjs
- tests/workflow-integration.py with CAREPLUS_NOTIFICATION_EVENTS_ONLY=1
- tests/notification-browser-live.mjs
- tests/admin-review-browser.mjs

The first download test used an invisible test link and failed; the locator was fixed and all format download cases subsequently passed. A rejected headed-browser launch created no fixtures. Cleanup was checked independently after the failed and successful runs.
