# User workflows


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Admin onboarding
Login → create faculty/student identities → configure parent contacts → courses/batches → faculty assignments/enrollments → weekly schedules → preview sessions → monitor. Deactivation blocks access but preserves history.

## Scheduling
At 00:05 IST daily, scheduler checks active schedules and holidays, upserts session snapshots and pending roster records. Run catch-up on startup; reconcile missed days without fabricating punches. Prevent duplicate jobs with unique occurrence keys and lease. Schedule edits affect future sessions only; explicit reschedule links replacement to original.

## Faculty
Login → assigned classes → clock-in → server validates and commits → active class → mark roster individually or bulk pending-only → save status or save and broadcast → clock-out → finalize. Missing clock-out stays an exception, never silently invented.

## Student
Login → enrolled classes → self check-in → server confirmation → view history. Report self absence or class issue with note. Student cannot select another student's identity. Issue acknowledgement is not a confirmed official class status.

## Issue review
OPEN → authorized confirmation or rejection → update status when applicable → queue appropriate broadcast → RESOLVED. Reviewer cannot confirm own disputed faculty absence. Immediate internal alert for unverified reports; only confirmed class-wide issues reach all families. This is a deliberate change from prototype's immediate broadcast/status update.

## Leadership
Filter daily live monitor by mode, batch, faculty, status; inspect actual vs scheduled times and attendance; preview/send authorized alert; download scoped reports; verify audit chain.

## Exception handling
Network failure: show unconfirmed state, retry same idempotency key. Email failure: attendance remains committed, retry worker separately. Cancelled/postponed sessions reject new punches; prior records remain. Correction: authorized admin records reason and effective status without changing original timestamps.
