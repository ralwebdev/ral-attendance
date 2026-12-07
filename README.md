# RAL Attendance — Architecture documentation

## Current implementation

The repository includes authentication, an initial admin directory, scheduling, attendance, issues, notifications, and dashboard/report work in progress. It is not ready for production or real attendance. See [implementation status](docs/IMPLEMENTATION_STATUS.md) for verification and open decisions.

Use Node.js 22. Install with `npm ci`, copy `backend/.env.example` to `backend/.env`, and configure the MongoDB URI, application origin, access-token secret and approved token lifetimes. No lifetime values are assumed by the application. Run `npm run dev:backend` and `npm run dev:frontend`; Vite proxies API and health requests to the API on port 4000. MongoDB must be reachable at API startup. `/health` is liveness; `/ready` reports the database connection state, not transaction capability. Unique and TTL indexes for users and refresh sessions are created at startup; existing conflicting data must be resolved before startup.

There is no public signup. For an empty user collection only, an operator can set `RAL_BOOTSTRAP_PASSWORD` in their process environment and run `node scripts/create-admin.js` from the backend directory; the script prompts for the other fields. Remove the environment variable afterward. Admins can create faculty and student accounts in the directory. Configure all SMTP fields to enable password reset; without them the reset API returns unavailable. The SMTP account must permit TLS and send as the configured sender. Verify actual delivery in staging before use.

Run `npm test` and `npm run build` from the root. To run MongoDB integration tests, set `TEST_MONGODB_URI` and `TEST_MONGODB_REPLICA_URI` to a disposable MongoDB replica set; tests create and delete uniquely named test databases. Without these variables, the corresponding tests are skipped. CI provisions a disposable replica set. Password-reset email delivery uses a test adapter in the integration tests only. Multi-document directory writes require a replica set; a standalone MongoDB server cannot execute them.

## Scheduler

Maintain the holiday calendar before the affected IST date. Set `SCHEDULER_START_DATE` in `backend/.env` to the first IST date that the scheduler is responsible for, then run `npm run scheduler -w backend` as a **separate, supervised process**. It checks after 00:05 IST, snapshots today's eligible schedules and records earlier missed dates for admin review rather than fabricating historical rosters. It uses a database lease and unique occurrence indexes. Missed-date resolution, production monitoring and operational review are not yet implemented; do not treat the scheduler as production-ready. New schedules and holiday changes must be entered before their effective date. Only same-day recurring class times are currently supported.

## Attendance policy configuration

Before testing punches, set every attendance policy variable listed in `backend/.env.example` to an approved nonnegative whole number of minutes and restart the API. `ATTENDANCE_GRACE_TIME_MINUIT` is the configured grace period; the faculty and student opening and closing values are minutes before and after the scheduled start. `EARLY_COMPLETION_THRESHOLD_MINUTES` is how many minutes before the scheduled end the class must finish to be classified early. Values up to 10,080 minutes are accepted as a technical safety bound. No default policy values are supplied. When any value is missing or invalid, punches return `POLICY_UNAVAILABLE`; faculty roster marking and admin corrections are separate operations.

Punches and marks require a MongoDB replica set and an `Idempotency-Key`. They use server time, never browser time. The host clock must be monitored and synchronized; an NTP health gate is not yet implemented, so do not use this for actual attendance. Audit hashing is tamper-evident and does not protect against an attacker with privileged database access; append-only database permissions and externally protected checkpoints are still required.

## Issue alerts and email worker

Reports are unverified until an authorized reviewer confirms them. Unverified internal alerts target Admin and assigned Faculty; confirmation queues a class-wide or student-specific alert using server-resolved recipients. Confirmed postponements pause punches for admin handling. Missing contacts or class details hold the alert for review. Confirmed student absence does not automatically change attendance; an admin correction remains a separate action.

Configure the SMTP settings plus `EMAIL_INSTITUTION_CONTACT`, `EMAIL_MAX_ATTEMPTS`, and `EMAIL_SEND_INTERVAL_MS` in `backend/.env`, then run `npm run email-worker -w backend` as a separately supervised process. Use a replica set and only one worker until shared provider-rate coordination is implemented. The worker sends separate messages per deduplicated recipient. A provider-accepted message is shown as `ACCEPTED`, not delivered. The tests use a test-only transport; actual SMTP credentials and staging delivery have not been tested. Never run the worker against real recipients until configuration, privacy, and deployment have been reviewed.

## Dashboard and reports

The live monitor polls every 15 seconds when visible. Admin and CEO see all sessions; Faculty see assigned sessions; Students do not have dashboard access. Attendance CSV/PDF exports apply the same session scope and Students receive only their own records. Audit CSV is restricted to Admin and CEO. All report dates are inclusive IST dates, with an implementation limit of 366 days per request. CSV cells are escaped to reduce spreadsheet formula execution risks. CSV and PDF exports contain sensitive attendance information; audit CSV includes audit payloads and must be handled accordingly.

Set `REPORT_PDF_FONT_PATH` in `backend/.env` to an installed TTF or OTF font with coverage for all required scripts and names. PDF requests return unavailable when the font is missing or invalid. Font coverage, browser rendering, large-report performance, access controls and production infrastructure still need review. Reports use current directory names and course details because historical names were not included in session snapshots.

Use `docs/01` through `docs/13` in numerical order. These are implementation specifications, not source code.

## Source baseline
- `ral_online_attendance_tamper_proof_class_alert_portal (1)(1).html`: UI and demonstration behavior.
- `ral_online_attendance_mern_developer_workflow_blueprint(1).md`: original requirements and technical proposal.

## Decision register
The package follows the expanded framework previously proposed: modular monolith, 16 collections, separate attendance records, multiple sessions per day, FACULTY canonical role (original TEACHER), separate CEO permissions, authorized issue review, asynchronous email outbox, distinct faculty marks/self punches, append-only corrections and external audit checkpoints. These extend or change the original blueprint; confirm with project owner. QR, geolocation and meeting integration are later enhancements.

## Getting started with Codex
Copy `docs/` to the repository root. Keep original prototype and blueprint as reference files (not bundled here). Ask Codex to read the docs, inspect the repo and execute Phase 1 from document 11, reporting tests and blockers before continuing.

Policy decisions listed in documents 01 and 13 remain open. Do not deploy without approval.
