# Implementation plan


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Dependency-ordered phases
| Phase | Workload estimate | Deliverables / exit gate |
|---|---:|---|
| 1 Foundation | 5% | repo, config validation, DB, error handling, UI shell, CI smoke test |
| 2 Auth/RBAC | 10% | four roles, login/logout/refresh/reset, access tests |
| 3 Master data | 15% | faculty/student/course/batch/enrollment CRUD and validation |
| 4 Scheduling | 10% | IST recurrence, snapshots, recovery, reschedule, no duplicates |
| 5 Attendance | 20% | atomic punches, roster, correction history, audit append, concurrency tests |
| 6 Issues/alerts | 10% | review, recipient rules, transactional outbox, retries |
| 7 Dashboard/reports | 10% | scoped KPIs, socket/polling, CSV/PDF |
| 8 Hardening | 10% | chain verification/checkpoints, permissions, privacy and security tests |
| 9 Deployment | 10% | end-to-end tests, HTTPS, worker/scheduler, backup/restore, operational runbook |

Weights are planning estimates, not measured progress. Security begins in phase 1; audit append is part of phase 5, not deferred. Every phase includes tests, migrations/index changes, documentation and a review gate.

## Codex operating instructions
Read all docs and original references. Inspect repository before changes; if empty, scaffold frontend/backend. Implement one phase at a time. Do not invent policy values or claim success without tests. Keep source UI behavior unless explicitly changed in decision register. Report changed files, tests run/results, unresolved issues and next phase. Never commit secrets or demo production credentials. Do not deploy without approval.

## Definition of done
Feature implemented end-to-end, backend authorization and validation, tests passing, no fake success paths, error/empty states, documentation current, security risks reviewed. Release blocked on unresolved attendance windows, retention and escalation policies, production provider setup and restore verification.
