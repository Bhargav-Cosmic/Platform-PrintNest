# Phase 1–3 implementation status

The project remains on the original React/Vite + Express application. No parallel prototype, AWS account, cloud database, or payment provider is required for local development. Shops and orders use local JSON files; accounts use a local JSON file; print documents use private local directories. The storage code is isolated so an S3 implementation can replace the local adapter later, but no cloud migration or cloud credentials are wired in.

## Phase 1 — Existing product UX

Implemented in the main application:

- Customer shop QR route, shop availability, print options, server-calculated quote, cash-at-counter flow, tracking route, and browser-local recent order links.
- Upload progress feedback with PDF validation responses.
- Merchant overview, order queue/details, pricing, services, shop settings, QR, agent pairing/health, printer inventory, and data-backed reports/export.
- Responsive PrintNest visual tokens in `DESIGN_SYSTEM.md`.

Still incomplete against the PDF: dedicated closed-shop interaction review across every viewport; customer payment success/failure from a payment gateway; persistent customer account/order history; reprint/refund request workflow; staff management; full onboarding/hours/holiday workflow; platform support, audit, plans, and feature-flag screens; exhaustive screen-by-screen accessibility and device QA.

## Phase 2 — Identity and tenant isolation

Implemented locally: password hashing, rate-limited login/register, shop membership/role claims, tenant-scoped authorization, owner/manager/staff role checks for merchant reads/writes, 15-minute access sessions, local mutation audit events, separate platform-admin token, and a loopback-only seeded demo path outside production.

Still incomplete: email/phone verification, MFA, secure refresh-token rotation, session persistence/revocation, membership invitation/removal UI/API, organization/branch entities, and comprehensive automated cross-tenant API tests. Local JSON is not a multi-process transactional database.

## Phase 3 — Secure document handling

Implemented locally: private `temporary`, `processing`, `quarantine`, and `audit-export` directories; PDF extension/MIME/signature validation; five-file and 20 MB-per-file limits; SHA-256 checksum metadata; scanner integration through `CLAMSCAN_PATH`; production upload rejection if the scanner is not configured; one-use, two-minute agent file grants; cleanup of stale temporary files, unpaid uploads, and completed jobs; customer responses omit storage keys and file paths.

Still incomplete: actual S3 buckets/policies/signed multipart URLs, encryption-at-rest configuration, antivirus installation and scan evidence in this environment, resumable/cancelable multipart uploads, storage lifecycle policies, and cloud retention/deletion verification. Do not mark Phase 3 as production-ready until these are supplied and validated.
