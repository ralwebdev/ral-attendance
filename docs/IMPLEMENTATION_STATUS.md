# Implementation status

## Phase 1 — Project Foundation

- Implemented separate React/Vite and Express/Mongoose projects; startup configuration validation; database connection and readiness; bounded JSON parsing, Helmet, request IDs and a safe error envelope; responsive branded shell; npm workspace scripts and CI smoke workflow.
- No database collections, migrations or indexes are introduced in this phase. Automatic index creation is disabled; explicit index management is required when schemas are added.
- The shell has no operational controls. Authentication, authorization, CSRF protection and role-specific views are Phase 2 or later; no protected business endpoints exist yet.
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

## Next phases

Phase 2 authentication and RBAC must wait for Phase 1 review. All subsequent features and acceptance scenarios in `11_IMPLEMENTATION_PLAN.md` and `12_TESTING_PLAN.md` remain pending.
