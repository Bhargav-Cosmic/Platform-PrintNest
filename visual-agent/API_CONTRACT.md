# Parent API contract (proposal; no routes are assumed here)

The visual agent intentionally ships **without an HTTP/API adapter**. The parent
server must implement an adapter for the operations in `visual_agent.api.AgentAPI`.
Agree on route names, versioning, and authentication before writing that adapter;
the operation names below describe semantics, not existing backend endpoints.

All server traffic uses authenticated TLS. The pairing code is one-time/short-lived,
must not appear in logs, and is exchanged for a scoped agent identity/credential.
Credentials are stored by the host using Windows-protected storage in a later
integration; this foundation does not persist them.

## Operations and minimum payloads

| Operation | Request | Response / behavior |
|---|---|---|
| Pair | Pairing code and agent build/version | Paired identity, short-lived credential, lease/heartbeat limits, and server capabilities. Reject invalid, expired, or already-consumed codes. |
| Heartbeat | Paired identity, agent status, confirmed capability set, last known job ID | Acknowledgement, server time, and optional lease-renewal instructions. Do not send local paths or document contents. |
| Claim job / lease | Paired identity and supported document types | No-work response or one job with opaque job ID, lease expiry, document type, and required settings. A lease is exclusive/renewable and server-side job claims are idempotent. |
| File grant | Paired identity and job ID | Short-lived HTTPS URL (or equivalent grant), safe display filename, SHA-256, maximum byte count, and expiry. Grant is scoped to this job and read-only. |
| Submit result | Paired identity, job ID, bounded state/result code, sanitized message, timestamps | Idempotent acknowledgement. Result states distinguish ready-for-review, not-submitted, failed, and (only after a separately approved implementation) submitted. Never infer physical printing from a UI action. |

The job payload must not contain an unrestricted local path or arbitrary command.
The agent verifies the granted digest and byte limit before exposing a file to a
handler. The server must reject result/job identity mismatches and replayed expired
leases. A future adapter must define retry/backoff, clock-skew handling, credential
rotation, and response schemas before being considered production-ready.

## Local model mapping

* `Job`: `job_id`, normalized `document_type`, and `FileGrant`.
* `FileGrant`: HTTPS URL, basename-only filename, hex SHA-256, bounded `max_bytes`.
* Pairing code configuration: `PRINTNEST_PAIRING_CODE`; server origin:
  `PRINTNEST_SERVER_URL`.
* `JobResult`/`JobState`/`ResultCode`: bounded local outcome vocabulary. This
  foundation finishes valid work at `ready_for_review`, never `submitted`.
