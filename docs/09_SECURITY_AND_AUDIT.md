# Security and audit design


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Threat model
Client time spoofing, direct API calls, cross-batch access, duplicate submissions, credential theft, audit modification, unauthorized exports and email spam. Server stamps prove receipt, not attendance duration or physical presence.

## Audit chain
Append event with sequence, actor/subject, action, session, canonical payload, server UTC timestamp, previous hash, schema version. Hash canonical bytes with SHA-256; include every security-relevant field. Store head and allocate sequence transactionally, retry conflicts; avoid ordering by timestamp alone. Verify sequence continuity, previous hash links, recomputed hashes, head and external signed checkpoint. Report first mismatch and verified range.

Audit database credentials allow insert/find only on audit logs; head update on separate collection. Privileged DB compromise can rewrite chain; store signed checkpoints externally with protected keys and restricted backup access. Hash chaining is tamper-evident, not tamper-proof. Protect checkpoint signing key separately. Define retention/archival with institution; do not silently delete historical records.

## Security checklist
- HTTPS, Helmet, strict input schemas, bounded payloads and CORS allowlist if cross-origin.
- Cookie security, CSRF protection, refresh rotation and reset token expiry.
- Object-level RBAC on every read/write/export/socket subscription.
- Rate limiting for auth, issues and broadcasts; request IDs and redacted logs.
- No passwords, tokens, provider secrets or unnecessary personal notes in audit payloads.
- Restricted database network and credentials; encrypted backups and restore tests.
- Monitor NTP health; alert on unsynchronized server and define fail-closed punch policy.
- Validate dependencies and test concurrency/security before rollout.

## Privacy
Minimize parent contact access and report fields; document purpose, retention, authorized correction and deletion/archival processes with institutional owner. No legal compliance certification is implied.
