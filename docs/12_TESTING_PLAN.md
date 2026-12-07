# Testing and acceptance plan


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Strategy
Vitest unit tests, Supertest API integration with isolated MongoDB replica set, Playwright browser journeys; fake email adapter in tests only, staging provider test before launch. Use deterministic clock abstraction in tests; production always server clock. CI runs lint, tests and build.

| ID | Scenario | Expected result |
|---|---|---|
| T01 | Invalid credentials/expired token | Generic failure; protected route denied |
| T02 | Student accesses another student's history | Denied, no data exposure |
| T03 | Faculty accesses unassigned roster | Denied |
| T04 | Scheduler runs twice or after downtime | One session per occurrence, no fake attendance |
| T05 | Same batch has two daily classes | Two distinct sessions |
| T06 | Student changes clock or sends timestamp | Server time used; optional diagnostic logged |
| T07 | Concurrent self punches | One immutable timestamp and one accepted event |
| T08 | Clock-out before clock-in | Rejected |
| T09 | Faculty marks roster | markedAt set, no fabricated self punch |
| T10 | Bulk action repeated | Existing marks preserved |
| T11 | Correct attendance | Original evidence preserved, reason/audit appended |
| T12 | Audit append fails | Attendance transaction rolls back |
| T13 | Student reports teacher absence | Internal alert; official status unchanged until review |
| T14 | Confirm class-wide event | Correct deduplicated recipients; privacy preserved |
| T15 | Provider temporary failure | Retry, no false delivery status |
| T16 | Worker restarts with leased job | Recover safely; uncertain delivery reconciled |
| T17 | Tampered audit field / removed record | Verification detects mismatch against checkpoint |
| T18 | Export with date filters and malicious cell | Correct scope/IST; formula injection neutralized |
| T19 | Socket subscription to unauthorized room | Denied |
| T20 | Browser reconnect or lost response | Refetch/retry without duplicate punch |
| T21 | IST midnight and grace boundary | Correct date and configured status |
| T22 | Cancelled/postponed class check-in | Rejected; history retained |
| T23 | CSRF request / rate-limit abuse | Rejected |
| T24 | Backup restore rehearsal | Records and audit/checkpoints recover within approved goals |

## Release acceptance
All critical auth, integrity, scheduling, attendance and privacy tests pass; actual email staging delivery verified; load test against expected concurrent users; manual accessibility and responsive checks; no unresolved critical vulnerabilities. Record evidence and failures rather than marking unexecuted tests passed. Performance targets and expected concurrency require owner approval.
