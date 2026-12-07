# Attendance engine


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Core rules
Use NTP-synchronized server UTC time at accepted request, display IST. Never accept client clockInAt/clockOutAt. Client drift >60 seconds is diagnostic only. Check active account, assigned/enrolled snapshot, session lifecycle and configured time window. Faculty self-punch and student self-punch are distinct from faculty roster marking.

## Transaction algorithm
```text
validate actor + session + idempotency key
begin transaction
  read current session/record and policy
  validate lifecycle, permitted window and ownership
  conditional update: only when original punch is null
  compute PRESENT/LATE using scheduled start + configured grace
  update session lifecycle if faculty action
  append audit event via serialized audit head
  persist idempotency receipt and outbox event if applicable
commit; retry transient conflicts safely
publish scoped update; return committed data
```
Concurrent requests must result in one accepted punch. MongoDB replica set required. No overwrite via generic update APIs. Faculty clock-out requires own clock-in and valid lifecycle. Early completion compares actual end with scheduled end and approved threshold.

## Roster and correction
Faculty marking stores markedAt and markedBy; never synthesizes a student self login. Bulk action only changes pending eligible students and records each subject. Separate current effective status from raw evidence. Admin correction appends reason, actor, prior/new effective status and audit reference; original punch immutable. Reconcile contradictory self/faculty evidence through explicit review.

## Configurable policy
Grace example 10 minutes from source; final value, check-in opening/closing, attendance finalization and early-end threshold not approved. Pending students should not be auto-absent until approved cutoff. Optional QR/campus IP is a later upgrade and not conclusive proof of presence.

## Tests
Parallel punch requests, changed client clock, forged IDs, unenrolled student, wrong faculty, cancelled session, invalid clock-out, duplicate bulk request, transaction rollback, IST midnight and correction preserving original timestamp.
