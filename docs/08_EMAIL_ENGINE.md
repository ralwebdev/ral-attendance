# Email and notification engine


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Recipient policy
| Event | Recipients |
|---|---|
| Confirmed delay/postponement/faculty absence/early completion | Admin, CEO, assigned faculty, enrolled students and their parents |
| Student absence | Admin, CEO, assigned faculty, affected student and parent only |
| Unverified issue | Admin and assigned faculty; CEO optional by policy |

Resolve from database/session roster, normalize and deduplicate. Never accept arbitrary recipients from browser. Separate family messages or BCC; avoid sensitive individual reasons in class-wide content. Preview returns safe recipient counts and redacted detail according to role.

## Durable processing
Business transaction inserts outbox event with unique eventKey. Worker claims due event atomically using lease, generates template, creates per-recipient email log and sends via configured provider. Retry transient errors with capped exponential backoff; permanent errors and exhausted attempts require review. Expired leases recover. Provider calls cannot be atomic with DB: document possible duplicate delivery after crash; use provider idempotency where available and reconcile before retrying uncertain sends.

## Status model
PENDING → PROCESSING → ACCEPTED → DELIVERED or BOUNCED; FAILED for terminal send errors. Provider acceptance is not proof of delivery. Authenticated provider webhooks update delivery/bounce idempotently; SMTP without delivery feedback remains ACCEPTED. Record provider message ID, attempts and redacted error.

## Templates
Subject: `[RAL] {event} — {batchCode} — {dateIST}`. Body: course, class mode, scheduled time, confirmed exception, revised schedule when applicable, next action and institutional contact. Escape user content. Do not include private notes by default.

## Configuration
Nodemailer SMTP/SES adapter, sender identity, provider credentials, reply-to, max attempts, rate limit. Store secrets server-side. Use Mongo outbox polling initially; BullMQ/Redis optional. No Apps Script/mailto fallback or fake SENT in production.
