# RAL Attendance — Architecture documentation

## Phase 1 foundation

The repository now includes a React/Vite shell and an Express/Mongoose API foundation. It is not ready for real attendance or production use. Sign-in, authorization and operational workflows are not implemented. See [implementation status](docs/IMPLEMENTATION_STATUS.md) for verification and open decisions.

Use Node.js 22. Install with `npm ci`, copy `backend/.env.example` to `backend/.env`, and configure the MongoDB URI and application origin. Run `npm run dev:backend` and `npm run dev:frontend`; Vite proxies API and health requests to the API on port 4000. MongoDB must be reachable at API startup. Run `npm test` and `npm run build` from the root. `/health` is liveness; `/ready` reports the database connection state, not transaction capability.

Use `docs/01` through `docs/13` in numerical order. These are implementation specifications, not source code.

## Source baseline
- `ral_online_attendance_tamper_proof_class_alert_portal (1)(1).html`: UI and demonstration behavior.
- `ral_online_attendance_mern_developer_workflow_blueprint(1).md`: original requirements and technical proposal.

## Decision register
The package follows the expanded framework previously proposed: modular monolith, 16 collections, separate attendance records, multiple sessions per day, FACULTY canonical role (original TEACHER), separate CEO permissions, authorized issue review, asynchronous email outbox, distinct faculty marks/self punches, append-only corrections and external audit checkpoints. These extend or change the original blueprint; confirm with project owner. QR, geolocation and meeting integration are later enhancements.

## Getting started with Codex
Copy `docs/` to the repository root. Keep original prototype and blueprint as reference files (not bundled here). Ask Codex to read the docs, inspect the repo and execute Phase 1 from document 11, reporting tests and blockers before continuing.

Policy decisions listed in documents 01 and 13 remain open. Do not deploy without approval.
