# RAL Online Attendance — MERN Stack Developer Workflow & Technical Blueprint

**Organization:** Red Apple Learning (RAL)  
**Product:** Tamper-Proof Online & Offline Class Attendance & 1-Click Broadcast Alert Portal  
**Target Stack:** MongoDB, Express.js, React (Vite + Tailwind CSS), Node.js (MERN)

---

## 1. Product Overview & Core Objectives

This portal eliminates blind spots around daily class operations (both **Online** and **Offline**) by providing:
1. **Tamper-Proof Timestamped Logins:** Teachers and students record verified login/logout times stamped strictly by the backend server in IST (`Asia/Kolkata`)—manual time entry or backdating is impossible.
2. **Real-Time Class Status Tracking:** Immediate visibility into whether classes are running `On-Time`, `Delayed`, `Postponed`, ended early (`Early Completion`), or facing `Teacher Absent` / `Student Absent` issues.
3. **1-Click Multi-Recipient Email Broadcasting:** A single click shoots a standardized alert email simultaneously to **RAL Admin**, **CEO**, **Assigned Teacher**, **Affected Student(s)**, and **Parents**.
4. **Downloadable Audit & Attendance Reports:** Exportable CSV/PDF reports containing locked login/logout timestamps, class modes, and cryptographic SHA-256 audit hashes.

---

## 2. Recommended Tech Stack

| Layer | Technology / Library | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React (Vite) + Tailwind CSS + Axios + React Router | Role-based UI (Admin Monitor, Teacher Portal, Student Portal, Audit Log, Directory) |
| **Backend** | Node.js + Express.js | REST API, business logic, authoritative timestamping |
| **Database** | MongoDB + Mongoose ODM | Persistent storage for users, batches, sessions, email logs, and append-only audit logs |
| **Auth & RBAC** | JWT (HTTP-only cookies) + `bcrypt` | Secure authentication for `ADMIN`, `CEO`, `TEACHER`, and `STUDENT` roles |
| **Email Engine** | Nodemailer (Google Workspace SMTP / SendGrid / AWS SES) | 1-click multi-recipient email broadcasting |
| **Scheduling** | `node-cron` | Daily auto-generation of `class_sessions` at `00:05 IST` |
| **Reports** | `json2csv` (CSV) & `pdfkit` / Print CSS (PDF) | Downloadable attendance and audit trail exports |
| **Real-Time (Optional)** | Socket.io | Live push updates to the Admin/CEO Monitor dashboard |

---

## 3. Tamper-Proof Timestamping Workflow (Core Security Rule)

In production, **never trust the client device's clock**.

1. **Server-Generated Timestamps Only:**  
   When a Teacher or Student clicks **Clock In** or **Clock Out**, the React frontend sends the request *without* a trusted timestamp. The Node.js backend stamps the record using its NTP-synced server clock (`new Date()`) and formats display/report values in `Asia/Kolkata` (IST).
2. **Client Clock-Drift Detection:**  
   The frontend attaches an `X-Client-Time` header (epoch ms). Express middleware compares it against `Date.now()`. If `Math.abs(serverTime - clientTime) > 60000` (60 seconds), the server still records **Server Time** and flags `clockDriftDetected: true` with `clientDriftSeconds` in the audit log.
3. **Immutable Punch Locking:**  
   Once `loginAt` or `logoutAt` is recorded on a session document, `loginLocked` / `logoutLocked` is set to `true`. Any subsequent attempt to overwrite or edit that timestamp returns `403 Forbidden`.
4. **SHA-256 Hash Chaining:**  
   Every attendance punch appends an immutable record to `audit_logs`. Before saving, Node's built-in `crypto` module computes:
   ```text
   hash = SHA256(batchId | mode | userId | role | action | serverIsoTime | prevHash)
   ```
   Admins can trigger a 1-click verification endpoint to recompute the chain and confirm zero manual tampering in the database.

---

## 4. MongoDB Collections (Mongoose Schemas)

### A. `users`
```javascript
{
  userId: { type: String, unique: true, required: true }, // e.g., STU-101, FAC-01
  name: { type: String, required: true },
  email: { type: String, unique: true, required: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['ADMIN', 'CEO', 'TEACHER', 'STUDENT'], required: true },
  parentName: { type: String },   // Required when role === 'STUDENT'
  parentEmail: { type: String },  // Required when role === 'STUDENT'
  isActive: { type: Boolean, default: true }
}
```

### B. `batches`
```javascript
{
  batchCode: { type: String, unique: true, required: true }, // e.g., RAL-GD-101
  courseName: { type: String, required: true },
  mode: { type: String, enum: ['ONLINE', 'OFFLINE'], required: true },
  locationOrLink: { type: String }, // e.g., "Salt Lake Campus - Lab 2" or Google Meet URL
  scheduledTiming: {
    start: { type: String, required: true }, // "10:00"
    end: { type: String, required: true },   // "12:00"
    days: [{ type: String }]                 // ["Mon", "Wed", "Fri"]
  },
  teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  studentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }]
}
```

### C. `class_sessions` *(1 document per batch per date)*
```javascript
{
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true },
  date: { type: String, required: true }, // "YYYY-MM-DD" (IST)
  mode: { type: String, enum: ['ONLINE', 'OFFLINE'], required: true },
  classStatus: {
    type: String,
    enum: ['SCHEDULED', 'ON_TIME', 'DELAYED', 'POSTPONED', 'EARLY_COMPLETION', 'TEACHER_ABSENT'],
    default: 'SCHEDULED'
  },
  remarks: { type: String, default: '' },
  teacherAttendance: {
    status: { type: String, enum: ['PENDING', 'PRESENT', 'LATE', 'ABSENT'], default: 'PENDING' },
    loginAt: { type: Date },
    logoutAt: { type: Date },
    loginLocked: { type: Boolean, default: false },
    logoutLocked: { type: Boolean, default: false },
    auditHash: { type: String }
  },
  studentAttendance: [{
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['PENDING', 'PRESENT', 'LATE', 'ABSENT'], default: 'PENDING' },
    loginAt: { type: Date },
    loginLocked: { type: Boolean, default: false },
    markedBy: { type: String, enum: ['SELF', 'TEACHER'] },
    auditHash: { type: String }
  }]
}
```

### D. `audit_logs` *(Append-Only)*
```javascript
{
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassSession' },
  batchCode: { type: String, required: true },
  mode: { type: String, enum: ['ONLINE', 'OFFLINE'] },
  userId: { type: String, required: true },
  userName: { type: String, required: true },
  role: { type: String, required: true },
  action: { type: String, required: true },
  serverTimestamp: { type: Date, required: true },
  clientDriftSeconds: { type: Number, default: 0 },
  clockDriftDetected: { type: Boolean, default: false },
  ipAddress: { type: String },
  prevHash: { type: String, required: true },
  hash: { type: String, required: true }
}
```

### E. `email_logs`
```javascript
{
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassSession' },
  batchCode: { type: String, required: true },
  eventType: { type: String, required: true },
  triggeredBy: { type: String, required: true },
  recipients: [{ type: String }],
  subject: { type: String, required: true },
  body: { type: String, required: true },
  deliveryStatus: { type: String, enum: ['SENT', 'FAILED'], default: 'SENT' },
  sentAt: { type: Date, default: Date.now }
}
```

---

## 5. End-to-End API & User Workflows

### Step 1: Daily Session Initialization (Cron Job)
* Run a `node-cron` task every day at `00:05 IST`.
* Query all active `batches` scheduled for the current weekday.
* Create a `class_sessions` document for each batch with `classStatus: 'SCHEDULED'` and initialize `studentAttendance` entries with `status: 'PENDING'`.

### Step 2: Teacher Portal Endpoints
| Method | Endpoint | Behavior |
| :--- | :--- | :--- |
| `POST` | `/api/sessions/:sessionId/teacher/clock-in` | Verifies `TEACHER` JWT & `loginLocked === false`. Stamps `loginAt = new Date()`, locks it, auto-marks `PRESENT` or `LATE` based on grace window (e.g., 10 mins), writes to `audit_logs`, returns locked IST time + hash. |
| `POST` | `/api/sessions/:sessionId/teacher/clock-out` | Requires `loginLocked === true` and `logoutLocked === false`. Stamps `logoutAt = new Date()`, locks it, and appends to `audit_logs`. |
| `PATCH` | `/api/sessions/:sessionId/status` | Updates `classStatus`, `remarks`, and student roster statuses (locking each student's `loginAt` on first `PRESENT`/`LATE` mark). If `triggerBroadcast: true`, invokes the **1-Click Email Engine**. |

### Step 3: Student Portal Endpoints
| Method | Endpoint | Behavior |
| :--- | :--- | :--- |
| `POST` | `/api/sessions/:sessionId/student/clock-in` | Verifies `STUDENT` JWT & batch enrollment. Checks `loginLocked === false`. Stamps `loginAt = new Date()`, sets `status = 'PRESENT'` (or `'LATE'`), locks it, and writes to `audit_logs`. |
| `POST` | `/api/sessions/:sessionId/student/report-issue` | Logs `Student Absent (Self)`, `Teacher Absent`, `Class Delayed`, `Postponed`, or `Ended Early` with remarks. Updates session, logs to `audit_logs`, and automatically triggers the **1-Click Email Engine**. |

### Step 4: 1-Click Multi-Recipient Email Broadcast Engine
* **Endpoint:** `POST /api/alerts/broadcast` *(also invoked internally by Teacher/Student issue controllers)*
* **Recipient Resolution Logic:**
  1. Fetch global `ADMIN` and `CEO` emails from `settings` / `users`.
  2. Fetch the batch's assigned `TEACHER` email.
  3. **Class-Wide Events** (`Delayed`, `Postponed`, `Teacher Absent`, `Early Completion`): Include **all** students in the batch and **all** of their parents' emails.
  4. **Student-Specific Events** (`Student Absent`): Include only the affected student(s) and their parent(s).
  5. Deduplicate all email addresses using a JavaScript `Set`.
* **Dispatch:** Send via Nodemailer (`to`: Admin, CEO, Teacher; `bcc`: Students & Parents to protect family email privacy). Persist the dispatch record in `email_logs`.

### Step 5: Admin Live Monitor, Integrity Check & Downloadable Reports
| Method | Endpoint | Behavior |
| :--- | :--- | :--- |
| `GET` | `/api/sessions/live?date=YYYY-MM-DD&mode=ALL&status=ALL` | Returns live KPI totals (Scheduled, On-Time, Delayed/Postponed, Absences, Verified Punches) and filtered session rows. |
| `GET` | `/api/reports/attendance-csv?from=YYYY-MM-DD&to=YYYY-MM-DD` | Streams a downloadable `.csv` containing Batch, Mode, Course, Faculty, Locked Teacher Login/Logout IST, Class Status, Student Name, Student Status, Locked Student Login IST, Parent Email, and SHA-256 Hashes. |
| `GET` | `/api/reports/audit-csv` | Streams the complete `audit_logs` collection as a `.csv`. |
| `GET` | `/api/audit/verify` | Walks `audit_logs` chronologically, recomputes every SHA-256 hash, and returns `{ valid: true/false, totalRecords, tamperedRecordId }`. |

---

## 6. React Frontend Architecture

```text
client/src/
├── context/
│   └── AuthContext.jsx          # JWT session state & role-based route protection
├── services/
│   └── api.js                   # Axios instance injecting X-Client-Time header
├── components/
│   ├── TopBar.jsx               # Server-synced IST clock + clock-drift warning banner
│   ├── StatusPill.jsx           # Color-coded semantic badges (On-Time, Delayed, Absent)
│   └── BroadcastModal.jsx       # Confirmation modal showing recipients, subject & body
├── pages/
│   ├── LiveMonitor.jsx          # Admin/CEO KPIs, Online/Offline filters, CSV/PDF export
│   ├── TeacherPortal.jsx        # Locked Clock-In/Out, student roster, 1-click broadcast
│   ├── StudentPortal.jsx        # 1-click verified self-login + issue/absence reporter
│   ├── AuditAndEmailLog.jsx     # Hash-chained audit table, Verify button & Email history
│   └── DirectorySetup.jsx       # Manage Admin/CEO emails, batches, faculty, students
└── App.jsx
```

---

## 7. Production Hardening & Deployment Checklist

1. **Offline Class Geofencing / QR Check-In (Recommended Upgrade):**  
   For `OFFLINE` batches, validate the request IP against the Red Apple Learning campus static Wi-Fi IP or require scanning a rotating 60-second classroom QR code so users cannot punch in remotely.
2. **Server NTP Synchronization:**  
   Ensure the Node.js host (AWS EC2, Render, DigitalOcean, etc.) runs `chrony` or `ntpd` so server timestamps remain accurate to the millisecond.
3. **Database-Level Immutability:**  
   Configure a dedicated MongoDB role for `audit_logs` that only permits `insert` and `find` (revoking `update` and `delete`) to guarantee tamper-proof compliance.
4. **Rate Limiting & Async Email Queues:**  
   Apply `express-rate-limit` on `/api/alerts/broadcast` to prevent accidental double-clicks/spam, and use **BullMQ + Redis** to process multi-recipient email sends asynchronously with automatic retries.