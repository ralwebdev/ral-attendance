# Implementation status

## Phase 1 — Project Foundation

- Implemented separate React/Vite and Express/Mongoose projects; startup configuration validation; database connection and readiness; bounded JSON parsing, Helmet, request IDs and a safe error envelope; responsive branded shell; npm workspace scripts and CI smoke workflow.
- No database collections, migrations or indexes are introduced in this phase. Automatic index creation is disabled; explicit index management is required when schemas are added.
- Authentication work is recorded under Phase 2 below; no attendance or class-management endpoints exist yet.
- Production requires a MongoDB replica set, HTTPS and secured deployment configuration. Readiness checks connection state, not transaction support or NTP health.

## Verification and errors

- `npm test`: passed, 3 foundation tests covering configuration, readiness, errors and security headers.
- `npm run build`: passed for the frontend.
- `npm install`: completed with zero reported vulnerabilities after upgrading Vitest to address three initial development dependency advisories.
- Mongoose connected successfully to the existing local MongoDB service and ran a read-only hello command. The service did not report a replica set; transaction support was not tested.
- Hosted CI, browser rendering/accessibility, production deployment, and replica set integration have not been verified. The initial sandboxed npm install could not access the registry; the approved unrestricted install succeeded. PowerShell blocks `npm.ps1` on this host, so `npm.cmd` was used.

## Open decisions and risks

- Owner approval is needed for the expanded architecture and deviations in the root README decision register, including FACULTY naming, CEO permissions, separate attendance records, review before class-wide alerts, outbox and external checkpoints.
- Attendance grace period, check-in windows, absence cutoff, early completion threshold, cancellation and holidays, review SLA, correction authority, escalation, retention, backup objectives, token lifetimes, NTP failure policy and expected load remain unapproved. No values are implemented as policy.
- MongoDB provider, replica set deployment, domain, email provider and delivery configuration remain undecided. Database privileges, protected audit checkpoints, restore testing and operational monitoring remain future work.
- Server receipt timestamps do not prove physical attendance. Client timestamps must never be authoritative.

## Phase 2 — Authentication and RBAC

- Implemented user roles, bcrypt password verification, short-lived signed access cookies, hashed opaque rotating refresh sessions, session revocation, active-user checks, CSRF token and origin checks on authentication mutations, in-process rate limiting, generic credential/reset responses, one-use expiring password reset, and role authorization middleware. The sign-in/reset interface uses the API. Admin bootstrap is a local operator script limited to an empty user collection. There is no public signup or demo account.
- Reset is unavailable unless SMTP is configured; provider delivery has not been verified. The operator must supply access, refresh and reset lifetimes and a strong secret. Password reset requires at least 12 characters and at most 72 UTF-8 bytes; this provisional technical rule requires security-owner approval.
- `npm test` with `TEST_MONGODB_URI` set: 7 tests passed, including login for all four roles, wrong credentials, CSRF, refresh replay, logout, reset, deactivation and role checks. Tests use a real local standalone MongoDB database with a test-only email adapter. A first run of the four-role test failed because its student fixture reused an existing unique email; the fixture was corrected and the full suite passed. `npm run build` passed. Actual SMTP delivery, multi-process rate limiting, parallel session race behavior, hosted CI and browser accessibility have not been tested. Phase 1 replica-set verification also remains open.
- Rate limiting currently uses process-local memory; a shared store is needed before multiple API instances. Refresh rotation consumes the old session before creating the replacement, so interruption can require re-login. Concurrent refresh and logout have not been made transactional. Reset delivery is attempted asynchronously without an outbox; delivery failures are logged and the user must request another link. Reliable outbox delivery belongs to Phase 6.
- The empty-collection bootstrap check is not atomic across simultaneous operator processes; run a single bootstrap operator with restricted database access. Generic reset responses do not eliminate timing-based account enumeration; production authentication needs further review.
- Authentication endpoints have CSRF protection; future mutation routes must apply equivalent protection. Object-level authorization cannot be verified until protected resources exist. Deactivated users are denied immediately by authentication checks, but refresh-session rows are not proactively revoked by a deactivation workflow, which is not yet implemented. Token reuse does not revoke the entire session family. These are release risks, not claims of complete hardening.
- No class or directory records, role-specific resource scopes, reports, attendance timestamps or email broadcasts are implemented. Phase 2 remains incomplete until its limitations and verification gaps are addressed and reviewed. Do not proceed to Phase 3 without review.
