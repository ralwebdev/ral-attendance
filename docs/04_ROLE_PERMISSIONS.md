# Role permissions


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Access matrix
| Action | Admin | CEO | Faculty | Student |
|---|---|---|---|---|
| Directory and timetable write | All | No | No | No |
| Live monitor | All | All | Assigned | No |
| Read class | All | All | Assigned | Enrolled |
| Faculty punch | No | No | Own assigned | No |
| Student punch | No | No | No | Own enrolled |
| Mark roster | No | No | Assigned | No |
| Report issue | All | No | Assigned | Enrolled |
| Confirm class issue | All | No | Assigned, except own absence | No |
| Attendance correction | Authorized admin | No | Request only | Request only |
| Broadcast | All | All | Assigned | Issue submission only |
| Audit logs | All | All | No | No |
| Reports | All | All | Assigned | Own |
| Settings write | All | No | No | No |

## Enforcement
Authentication middleware verifies token and active account. Authorization middleware checks role; service checks resource ownership/enrollment from session snapshot. Never trust actorId, role, studentId or recipient list provided by client for self actions. Admin provisioning is restricted; CEO is not automatically admin. Apply identical scope to queries, CSV/PDF and socket rooms. Default deny. Log sensitive admin actions and denied high-risk requests without secrets.

## Authentication
Use bcrypt password hashes, short-lived JWT access cookie, rotating refresh tokens stored hashed, HttpOnly/Secure/SameSite cookies and CSRF token/origin validation for mutations. Revoke sessions on deactivation/password reset. Rate-limit login/reset; generic reset responses; no public signup or demo passwords in production. Confirm actual token lifetimes with security owner.
