# REST API specification


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Contract
Prefix `/api/v1`. JSON success `{data, meta}`; error `{error:{code,message,requestId}}`. 400 malformed, 401 unauthenticated, 403 unauthorized, 404 missing/scoped resource, 409 conflict, 422 invalid transition, 429 rate limit. Paginate list endpoints with bounded limit and stable cursor. All mutations validate strict schemas. Cookie auth and CSRF required. `Idempotency-Key` for punch/bulk/broadcast; same key and payload returns original result, conflicting payload returns 409.

| Method | Path | Request / result |
|---|---|---|
| POST | /auth/login | identifier,password → session cookies, user |
| POST | /auth/logout | revoke session |
| POST | /auth/refresh | rotate refresh token |
| GET | /auth/me | own identity |
| POST | /auth/forgot-password | identifier → generic acknowledgement |
| POST | /auth/reset-password | token,newPassword |
| GET/POST | /faculty | list/create faculty |
| PATCH | /faculty/:id | update/deactivate |
| GET/POST | /students | list/create student |
| PATCH | /students/:id | update/deactivate |
| GET/POST | /courses | list/create |
| GET/POST | /batches | list/create |
| PATCH | /batches/:id | update |
| POST | /batches/:id/enrollments | studentIds |
| POST | /batches/:id/assign-faculty | teacherId |
| GET/POST | /schedules | list/create recurring schedule |
| PATCH | /schedules/:id | change future schedule |
| GET | /sessions/today | scoped sessions |
| GET | /sessions/live | date,mode,status,search → rows/KPIs |
| GET | /sessions/:id | scoped detail |
| POST | /sessions/:id/reschedule | new timing,reason |
| POST | /sessions/:id/teacher/clock-in | no trusted timestamp |
| POST | /sessions/:id/teacher/clock-out | no trusted timestamp |
| POST | /sessions/:id/teacher/absent | reason → issue |
| POST | /sessions/:id/student/clock-in | no studentId or timestamp |
| GET | /sessions/:id/attendance | scoped roster |
| POST | /sessions/:id/attendance/mark | studentId,status,reason |
| POST | /sessions/:id/attendance/bulk | eligible studentIds,status |
| POST | /attendance/:id/correction | effectiveStatus,reason |
| GET | /attendance/me | own history |
| POST | /sessions/:id/issues | type,note |
| GET | /issues | scoped list |
| PATCH | /issues/:id/review | decision,resolution |
| PATCH | /sessions/:id/status | status,remarks,version,triggerBroadcast |
| POST | /alerts/preview | sessionId,eventType,affectedIds |
| POST | /alerts/broadcast | approved event reference → 202 queued |
| GET | /alerts/logs | scoped history |
| POST | /alerts/:id/retry | retry eligible failed recipients |
| GET | /notifications/me | own notifications |
| GET | /dashboard/summary | scoped KPI counts |
| GET | /system/time | serverIsoTime,timezone |
| GET | /audit/logs | leadership scoped paginated records |
| GET | /audit/verify | integrity result/checkpoint |
| GET | /reports/attendance-csv | from,to,filters |
| GET | /reports/attendance-pdf | from,to,filters |
| GET | /reports/audit-csv | from,to,filters |
| GET/PATCH | /settings | authorized read/write |

Static session routes must precede `/:id`. Apply role matrix in document 04. Report endpoints stream appropriate content types and sanitize spreadsheet formula prefixes. Date filters are IST dates converted to UTC half-open ranges.

## Punch example
```http
POST /api/v1/sessions/SESSION_ID/student/clock-in
Idempotency-Key: unique-request-key
X-Client-Time: 1796625000000
Content-Type: application/json

{}
```
Response data includes recordId, status, clockInAt (ISO UTC), source and auditHash. Client time header is optional diagnostic only. Return 409 for already-recorded conflicting punch, never replace original timestamp.
