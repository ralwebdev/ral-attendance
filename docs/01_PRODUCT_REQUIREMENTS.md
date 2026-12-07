# Product requirements


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Objective
Provide Red Apple Learning with a single portal for online and in-center class scheduling, timestamped faculty/student attendance, class exceptions, one-click email alerts and leadership oversight.

## Actors and scope
- Admin: manage directory, courses, batches, schedules, corrections, alerts and reports.
- CEO: monitor all classes, review audit/report data and send authorized alerts.
- Faculty (TEACHER in original blueprint): assigned classes, clock in/out, roster marking, status and alerts.
- Student: enrolled classes, self check-in, personal history and issue reporting.
- Parents: receive relevant emails; no login in MVP.

## Requirements
| ID | Requirement | Acceptance criterion |
|---|---|---|
| FR01 | Authentication and role access | Unauthorized routes and cross-batch access denied by API |
| FR02 | Directory | Admin can create/deactivate accounts and manage parent contacts |
| FR03 | Scheduling | Weekly schedule generates unique dated sessions in IST |
| FR04 | Faculty punches | Server stamps and locks first valid start/end |
| FR05 | Student attendance | Self check-in and faculty marking recorded separately |
| FR06 | Live monitor | KPIs and filtered rows reflect committed records |
| FR07 | Issues | Reports recorded; authorized reviewer confirms official status |
| FR08 | Broadcast | One action queues deduplicated, privacy-scoped email |
| FR09 | Audit | Append-only records and hash verification available to leadership |
| FR10 | Reports | Authorized CSV/PDF downloads with date filters |
| FR11 | Corrections | Original punches preserved and correction reason audited |

## MVP / later
MVP includes both class modes, directory, schedules, attendance, review, email, audit and reporting. Rotating QR, campus IP verification, meeting integrations, parent portal, mobile app and advanced analytics are later upgrades. Offline means physical classroom, not disconnected operation.

## Open policy decisions
Confirm grace period (source example 10 minutes), early/late check-in windows, early completion threshold, absence cutoff, cancellation and holiday rules, review SLA, correction authority, email escalation, retention and backup objectives. Do not silently hardcode these as institutional policy.
