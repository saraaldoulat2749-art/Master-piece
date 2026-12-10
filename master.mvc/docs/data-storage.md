# Data and storage

The project currently has no connected backend or database. All collections start
empty. Bundled accounts, products, pharmacies, appointments, orders and sample
profile records have been removed, together with their automatic seed routines.

UI drafts and settings use `models/page-state.js`, which holds values only in
JavaScript memory for the current document. Reloading, closing or navigating away
from a page discards them. Uploaded attachments also remain only in memory.
The application does not read or write browser storage, and ignores any records
left in a browser by an older version. Those old browser records are not erased
by this source change.

Registration and sign-in report that account services are unavailable. Payment
forms do not create simulated successful payments or activate subscriptions.
Protected pages still require authentication; multi-page booking and checkout
cannot retain state until server endpoints are implemented.

No database or JoPACC integration has been added. Display categories, form
options and configured service prices are UI configuration, not sample records.

Tests export `runNoPersistenceTests`, `runNurseScheduleTests`, `runLicenseTests`
and `runReliabilityTests` from the modules under `tests/` for execution in a
Node.js runtime.
