# React frontend architecture


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Stack and design
React/Vite, Tailwind CSS, React Router, Axios, TanStack Query; retain original red (#DC2626), white and slate UI, Inter typography and responsive tables. Replace DOM mutation/localStorage with components, state and API calls. Store no credentials or authoritative attendance locally.

| Route group | Pages |
|---|---|
| /login | role-aware sign-in, password reset |
| /admin | live monitor, faculty, students, courses/batches, schedules, attendance, issues, alerts, audit, reports, settings |
| /ceo | live monitor, faculty performance, exceptions, alerts, audit, reports |
| /faculty | today/classes, session detail, roster, clock in/out, issues, history |
| /student | today/classes, self check-in, report issue, history, notifications |

## Components
AppShell, RoleLayout, ProtectedRoute, TopBar, ServerClock, ClockDriftBanner, StatusPill, KPIGrid, SessionTable, FilterBar, PunchButton, AttendanceRoster, BulkMarkDialog, IssueForm, BroadcastModal, AuditTable, ExportControls, EmptyState, ErrorState, LoadingState.

## Data flow
AuthContext initializes `/auth/me`; Axios sends credentials, CSRF token and optional X-Client-Time. Query keys include user scope and filters; invalidate after committed changes and authorized socket events. Clear cache/socket on logout. Refresh via single-flight request; avoid infinite refresh loops. Clock display may estimate from last server response using monotonic elapsed time; label stale sync. Never use displayed clock as attendance evidence.

## UX acceptance
Disable pending actions, show server-confirmed timestamp only, handle 409 by refetching, preserve safe retry key, display queued vs delivered alerts accurately. Student identity from login, no arbitrary student dropdown. Keyboard navigation, labelled inputs, focus handling, accessible status text and responsive layout. Use print styles or backend PDF download. Socket reconnect triggers refetch; polling fallback.
