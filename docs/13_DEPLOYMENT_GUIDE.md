# Deployment and operations guide


**Status:** Proposed architecture, not implemented or tested. Source baseline: supplied RAL HTML prototype and MERN Developer Workflow & Technical Blueprint. Decisions extending or changing those sources are identified in this package.

## Proposed infrastructure
AWS Lightsail Ubuntu for Nginx, React static build, Express API, scheduler and email worker; separately hosted MongoDB replica set (not Lightsail relational database), SES/SMTP, S3 protected backups. Redis optional. This is a proposed topology, not provisioned infrastructure.

## Environment contract
```dotenv
NODE_ENV=production
PORT=4000
MONGODB_URI=
APP_ORIGIN=
JWT_ACCESS_SECRET=
JWT_REFRESH_SECRET=
APP_TIMEZONE=Asia/Kolkata
EMAIL_PROVIDER=
EMAIL_FROM=
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASSWORD=
```
Example only; actual names must match implementation. Validate startup config and reject missing production secrets. Keep credentials outside git, prefer restricted service identities. Configure policy values via validated settings.

## Deployment sequence
1. Provision host, firewall (public HTTPS/HTTP for certificate, restricted SSH), dedicated service user and private DB access.
2. Install supported Node LTS, Nginx, process supervisor and NTP client; verify clock synchronization.
3. Configure Mongo replica set credentials, audit-only collection permissions and backups; apply indexes/migrations.
4. Configure email sender/domain verification, production sending authorization and webhook authentication.
5. CI: install locked dependencies, test, build frontend, deploy versioned artifacts and environment config.
6. Serve frontend dist via Nginx SPA fallback; proxy `/api/` and `/socket.io/` to localhost API. Configure TLS, request size/timeouts, trusted proxy settings and secure cookies.
7. Run API, scheduler and worker separately under PM2/systemd; only one scheduler lease holder. Do not run cron independently in every API process.
8. Smoke test login, role boundaries, sample session, attendance, email and audit verification using staging accounts; remove test data per policy before production.

## Operations
Health/readiness endpoints check API/DB; monitor queue backlog, failed emails, scheduler lag, NTP health, disk and error rates. Rotate logs and secrets. Daily backup cadence proposed; agree RPO/RTO and retention. Store signed audit checkpoints separately and test restore. Roll back app release with compatible migrations; never restore old DB merely to undo deployment. Document incident response and owner contacts.

## Blockers before go-live
Domain, instance sizing, Mongo provider, mail credentials, actual expected load, attendance policy and data retention not supplied. Exact commands depend on implemented repository scripts and selected providers; do not treat this guide as a tested deployment script.
