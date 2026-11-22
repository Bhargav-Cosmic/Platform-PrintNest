# PrintNest Product Contract (Phase 0)

## Product requirements

PrintNest lets a customer scan a shop QR code, upload a document, select print options, receive a server-calculated quote, authorize payment, and track collection. A merchant configures shop availability, pricing, services, and printers, then receives authorized jobs through an outbound desktop-agent connection. Platform staff monitor tenants and service health. The first implementation is a local-first development product; it does not provide cloud durability or online payment processing.

### Roles and permissions

| Role | Scope | Allowed actions |
|---|---|---|
| Customer | Own order | Create an order, pay using a shop-enabled counter method, view its tracking status, request support (future). |
| Shop owner | One shop | Manage shop settings, pricing, services, orders, and paired print agent. |
| Shop manager/staff | Assigned shop membership | Manager can manage shop settings; staff can view and update queue status. Account membership records support role and shop scope; invitation and membership-management UI/API remain incomplete. |
| Platform admin | Platform | View tenant metrics and manage plans; access requires `SUPER_ADMIN_TOKEN`. |
| Support agent | Assigned support cases (planned) | Handle customer/merchant cases without unrestricted document access. |

Authorization invariant: every merchant write/read is scoped to the authenticated shop. Public customer APIs expose only customer-safe order data. The seeded demo admin bypass is limited to loopback outside production. Platform admin credentials are separate from shop sessions.

## State machines

```text
Order: draft -> pending_payment -> queued -> printing -> ready -> completed
                    |                 |          |
                    +-> cancelled     +-> failed-+-> queued (authorized retry)
                    +-> expired

Print job: queued -> downloading -> submitted -> ready
               |          |             +-> failed
               +----------+-> failed

Payment: pending -> pay_at_counter (merchant collection still due)
                  -> paid (only after trusted provider verification; provider not connected)
                  -> failed -> refunded (refund workflow not implemented)
```

The live local implementation uses a subset of these states. Counter confirmation is not represented as an online payment. Payment and job operations must be idempotent; job download grants are private, short-lived, and single-use.

## Threat model and invariants

- Threats: cross-tenant access, leaked agent credentials, public document links, forged payment success, replayed pairing/job messages, malicious uploads, brute-force login/pairing, and local file retention beyond the configured window.
- Controls currently present: shop membership checks, 15-minute in-memory access sessions, role-gated merchant operations, local mutation audit events, platform token checks, rate limits, one-use pairing codes, DPAPI-protected agent credentials, outbound-only agent connection, PDF signature checks and SHA-256 checksums, private agent download grants, safe customer response serializers, and cleanup timers. Malware scanning is optional for local development and required in production; configure ClamAV through `CLAMSCAN_PATH`.
- Remaining controls before production: durable account/session storage, short-lived signed user sessions and refresh rotation, email/phone verification, MFA, audit trail, malware scanning, encrypted cloud storage, provider webhook verification, signed agent distribution/updates, and security/load testing.
- Never trust browser payment state; never expose uploaded files or printers directly to the public internet; fail closed when authorization or file integrity cannot be established.

## Architecture, data, and API boundaries

```mermaid
flowchart LR
  Customer[Customer browser] -->|HTTPS/API| API[Express API]
  Merchant[Merchant browser] -->|HTTPS/API + Socket.IO| API
  API --> Local[(Local JSON store + private uploads)]
  API -->|authorized job event / one-use file grant| Agent[Paired Windows agent]
  Agent -->|local Windows spooler| Printer[Shop printer]
  Platform[Platform console] -->|token-protected API| API
  API -. future .-> Cloud[(PostgreSQL + private object storage + verified payment provider)]
```

Current local entities: shop, shop settings/hours, price configuration and versions, service catalog, shop-scoped stationery catalog/inventory, account with shop membership/role, in-memory expiring access session, order, uploaded file metadata/checksum, JSONL audit event, pairing code, print-agent state. Planned entities: organization/branch, managed membership invitations, holidays, quote, provider payment/refund, durable print job/lease, device registry, feature flag.

Current API boundaries: public shop/catalog and price quote; customer order create/pay/track; authenticated shop overview/order/pricing/service/settings/agent pairing and counter-payment reconciliation; tenant-authorized product inventory management; token-protected platform overview/plan update; authenticated agent registration/heartbeat/job status; one-use agent file download. Future APIs add staff/branches, refunds, notifications, and cloud-backed storage.

The shop workspace now includes the services catalog, shop profile and opening hours, order/payment acceptance toggles, separate settled revenue and counter balances, counter-payment collection, printer diagnostics/recovery, CSV order export, and shop-scoped stationery inventory. Product checkout validates the complete cart and available stock before deducting inventory. Plan selection currently changes shop metadata only; it does not charge a payment method or create recurring billing. UPI instructions are not equivalent to provider-verified payment.

## Later-phase acceptance criteria

| Phase | Acceptance gate |
|---|---|
| 2 | Verified identities, scoped shop membership/roles, branch and settings isolation tests. Local role/membership checks exist; verification, refresh rotation, invitations, and complete isolation coverage remain. |
| 3 | Private cloud uploads, checksum/type verification, malware quarantine, expiry/deletion proof. Local private storage, type/signature checks, checksums, quarantine, retention, and one-use grants exist; cloud storage and scanner-backed verification need environment setup. |
| 4 | Versioned backend quotes covering configured settings, taxes/discounts and printer capabilities. |
| 5 | Idempotent order/quote/payment transition and customer tracking integration tests. |
| 6 | Provider signatures/webhooks, duplicate delivery, refunds, reconciliation tests. |
| 7/7A | Nontechnical install/pair/discover/test/revoke/restart workflow verified on supported Windows printers. |
| 8 | Queue recovery, offline/heartbeat expiry, duplicate-job and retention tests. |
| 9/9A | Merchant operations and isolated catalog/inventory checkout tests. The local merchant controls and inventory validations are present; a production-backed catalog and payment-provider reconciliation remain future work. |
| 10 | Tenant administration, plans, commissions and feature flags under platform authorization. |
| 11 | Notification delivery/retry and preference tests. |
| 12 | Security review and measured load/abuse tests with documented limits. |
| 13 | Reproducible staging/production deployment, backups, monitoring and rollback. |
| 14 | Controlled pilot with documented reliability metrics and go/no-go review. |

## Phase 0 exit checklist

- [x] Existing repository builds and local services are documented.
- [x] Product requirements, roles, state machines, threat model, architecture, entities, API boundaries, and future phase gates are documented.
- [x] No real secret values are documented.
- [~] CI now checks JavaScript syntax, server unit tests, and the client build. Lint, static type, integration, and end-to-end jobs are still missing; the full shared-type/infrastructure monorepo is also not present.
