# Database schema


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Conventions
ObjectId references unless stated; Date values UTC; timestamps enabled on mutable documents; validate enumerations. Disable accounts rather than deleting historical identities. Snapshot session roster, faculty and timing when generated; later directory edits must not rewrite historical facts.

| Collection | Essential fields | Indexes |
|---|---|---|
| users | userId, name, emailNormalized, passwordHash, role, isActive | unique userId, emailNormalized |
| faculty_profiles | userId, metadata | unique userId |
| student_profiles | userId, parentName, parentEmail | unique userId |
| courses | code, name, active | unique code |
| batches | batchCode, courseId, teacherId, mode, locationOrLink, active | unique batchCode |
| enrollments | batchId, studentId, active, enrolledAt | unique batchId+studentId |
| schedules | batchId, weekdays, startLocal, endLocal, timezone, effectiveFrom, effectiveTo, active | batchId+active |
| class_sessions | scheduleId, batchId, teacherId, rosterIds, dateIST, mode, scheduledStartAt, scheduledEndAt, actualStartAt, actualEndAt, lifecycleStatus, classStatus, locationOrLink, remarks, version | unique scheduleId+scheduledStartAt; dateIST+mode; teacherId+dateIST |
| attendance_records | sessionId, userId, role, status, clockInAt, clockOutAt, markedAt, markedBy, source, version, corrections[] | unique sessionId+userId; userId+sessionId |
| issue_reports | sessionId, reporterId, type, note, status, reviewerId, reviewedAt, resolution | sessionId+status |
| audit_logs | sequence, actorId, subjectId, sessionId, action, payload, serverTimestamp, prevHash, hash, keyVersion | unique sequence; sessionId+sequence |
| email_logs | outboxId, recipient, providerMessageId, eventType, status, attempts, timestamps | unique outboxId+recipient; providerMessageId |
| notifications | userId, eventId, type, readAt | userId+readAt |
| outbox_events | eventKey, type, payload, state, attempts, nextAttemptAt, leaseUntil | unique eventKey; state+nextAttemptAt |
| settings | key, value, version | unique key |
| refresh_sessions | userId, tokenHash, expiresAt, revokedAt | unique tokenHash; TTL expiresAt |

## Enumerations
Role: ADMIN, CEO, FACULTY, STUDENT (normalize original TEACHER to FACULTY). Mode: ONLINE, OFFLINE. Lifecycle: SCHEDULED, IN_PROGRESS, COMPLETED, CANCELLED, POSTPONED. Operational status: SCHEDULED, ON_TIME, DELAYED, POSTPONED, EARLY_COMPLETION, TEACHER_ABSENT. Preserve exception history in audit events. Attendance: PENDING, PRESENT, LATE, ABSENT. Source: SELF, FACULTY, SYSTEM, ADMIN_CORRECTION. Issue status: OPEN, CONFIRMED, REJECTED, RESOLVED.

## Invariants
Original self punches immutable; faculty marks have markedAt, not fabricated self clockInAt. Correction entries preserve original and append actor/reason/effective status. Rescheduling keeps original occurrence identity and links replacement via replacesSessionId; use a separate occurrence key if necessary. Session snapshots allow multiple classes per batch/day. Use an audit-head settings document with transactional compare-and-set for sequence allocation. Create indexes explicitly before traffic. No cascading deletion of audit data; implement approved retention separately.
