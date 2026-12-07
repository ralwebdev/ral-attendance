# System architecture


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Architecture
Modular monolith: React/Vite/Tailwind frontend, Express/Node backend, MongoDB/Mongoose replica set. REST is the source of truth; Socket.IO is a scoped update mechanism. Nginx serves static assets and proxies API/socket requests. Email is sent by a separate worker via Nodemailer/SES or SMTP. MongoDB outbox is mandatory; Redis/BullMQ optional.

```mermaid
flowchart TD
  U[Admin / CEO / Faculty / Student] --> N[Nginx HTTPS]
  N --> R[React SPA]
  N --> A[Express REST and Socket.IO]
  A --> M[(MongoDB replica set)]
  W[Email worker] --> M
  W --> E[SES or SMTP]
  J[Scheduler] --> M
```

## Repository
```text
ral-attendance/
  frontend/src/{assets,components,layouts,pages,features,context,hooks,services,routes,utils}/
  backend/src/{config,modules,middlewares,jobs,workers,templates,sockets,utils}/
  backend/src/app.js
  backend/src/server.js
  backend/tests/
  backend/scripts/
  docs/
  deployment/
  README.md
```
Backend module convention: `*.model.js`, `*.repository.js`, `*.service.js`, `*.controller.js`, `*.routes.js`, `*.validation.js`, `*.test.js`. Modules: auth, users, faculty, students, courses, batches, schedules, sessions, attendance, issues, alerts, audit, reports, settings. Controllers validate/map HTTP; services enforce rules; repositories handle storage. Avoid cross-module direct writes; use service interfaces.

## Cross-cutting contracts
- UTC timestamps in DB, Asia/Kolkata for scheduling/display; never trust browser clock.
- Transaction groups attendance mutation, audit append and applicable outbox event.
- Publish socket updates only after commit; reconnect/refetch on missed events.
- Standard API error envelope; request ID; structured redacted logs.
- Use same-origin cookies, explicit CSRF protection and authorization checks.

## Source differences
The prototype's browser persistence, hardcoded demo credentials, browser hashing and Apps Script/mailto are not production components. Preserve interface and user workflows, not client-side trust. Separate attendance records and schedule/session entities extend the original five-collection blueprint.
