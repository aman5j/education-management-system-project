# EMS BACKEND & DATABASE OPTIMIZATION — PHASE 1 COMPLETE AUDIT REPORT

**Date:** 2026-12-26  
**Scope:** Strictly READ-ONLY backend & database performance and security audit  
**Repository:** `https://github.com/aman5j/education-management-system-project`  
**Branch:** `main`  
**Final Status:** **PARTIAL** *(complete static/architectural/security audit and safe unit-test baseline achieved; live MongoDB Atlas explain plans, `$indexStats`, runtime benchmarks, and DB-backed integration tests were intentionally NOT TESTED in this read-only phase)*

---

## 1. Executive Summary

This report documents a complete, evidence-based, read-only audit of the Education Management System (EMS) Node.js/Express/Mongoose backend (`backend/`).

### Key Confirmed Findings (by Severity)

- **CRITICAL (P0) — Confirmed Cross-Institute Data Exposure:**  
  `backend/src/controllers/pendingFeeReport.controller.js` (`getPendingFeeReportFilters` and `getPendingFeeReport`) executes completely **unscoped** `Course.find({})`, `Batch.find({})`, `Student.find({})`, and `StudentAdmission.find(filter)` queries with **no `instituteId` filter** and unscoped `.populate()` calls, exposing student PII and fee records across all institutes.
- **HIGH (P1) — Missing Tenant-Scoped Query Indexes & Global Unique Constraints:**  
  Across 70 Mongoose models in `backend/src/models/`, older high-volume collections (`StudentAdmission`, `Payment`, `Attendance`, `Notification`, `Student`, `Course`, `Exam`, `ExamResult`, `HallTicket`, `Expense`, `LeaveRequest`, `SupportTicket`, `SupportMessage`, `Assignment`, `PracticeAttempt`, `PracticeTest`) define indexes **without `instituteId` as the leading field**, forcing cross-tenant index/collection scans on shared MongoDB Atlas deployments. Additionally, `User.email`, `Category.categoryName`, `Certificate`, `HallTicket.hallTicketNo`, `InstituteLogo.version`, and `WebsiteBannerImage.version` enforce **global** uniqueness without `instituteId`.
- **HIGH (P1) — Unbounded Report Queries & In-Memory Pagination:**  
  `pendingFeeReport.controller.js`, `feeReport.controller.js`, `paymentReport.controller.js`, `batchReport.controller.js`, `courseReport.controller.js`, and `attendanceReport.controller.js` (`studentBreakdown`/`courseBreakdown`/`batchBreakdown`) load entire filtered datasets with multi-level `.populate()` calls into Node.js memory, compute summaries in JS, and paginate with `.slice()`.
- **HIGH (P1) — Per-Request Uncached Tenant & CORS Lookups + No MongoDB Pool Config:**  
  `backend/src/config/db.js` connects via `mongoose.connect(process.env.MONGO_URI)` with no pool/timeout options or lifecycle listeners. `backend/src/app.js` runs uncached `Institute.findOne()` inside `isRegisteredInstituteOrigin()` (CORS) and again inside global `resolveInstitute` middleware, plus `User.findOne().populate("assignedRole")` on every authenticated request (4 DB round trips before a controller even executes).
- **HIGH (P1) — Dashboard Query Fan-Out:**  
  `backend/src/services/dashboardOverview.service.js` executes **34 parallel MongoDB queries** per `/api/dashboard/overview` request (including 14 aggregations and 11 `.populate()` calls). `backend/src/controllers/studentPortal.controller.js` (`getStudentDashboard`) executes 4 sequential query waves (~14+ DB operations including an unbounded `Assignment.find()`).
- **MEDIUM (P2) — Auth Rate Limiting, Static `/uploads`, Redundant Indexes, Error Leakage, and Missing ESLint Config:**  
  No dedicated brute-force rate limiter on `/api/auth/login`, `/register`, `/forgot-password`, `/reset-password`; global `express.json({ limit: "12mb" })`; public unauthenticated `/uploads` static serving; 21 string-form `.populate()` calls without `match: { instituteId }`; redundant single-field indexes duplicating compound index prefixes; N+1 loops in `leaveRequest.controller.js` and `admission.controller.js`; 500-branch `$regex` `$or` checks in `studentImport.controller.js`; dead duplicate `error.code === 11000` block and verbose error logging in `app.js`; and missing `eslint.config.*` causing `npm run lint` to fail.

> **Important:** Strictly protected areas (`examResult.controller.js`, `examResultReview.controller.js`, `subjectQuestionBank.controller.js`, Certificate, Document Studio, My Documents, Google Meet/Live Class, Google Drive, Domain Management, Website Editor, Auth/Permission behavior, Frontend, and CSS) were **audited read-only only** and **not modified**.

---

## 2. Exact GitHub Commit Inspected

- **Local `HEAD` SHA:** `dc0eead25e7cc58e83d3a3941970c27a98f5726e`
- **Remote `origin refs/heads/main` SHA:** `dc0eead25e7cc58e83d3a3941970c27a98f5726e`
- **HEAD Commit Message:** `fabicon and title commit in index.html file in frontend commit done`
- **Recent History (verified via `git log -n 5 --oneline`):**
  1. `dc0eead` — fabicon and title commit in index.html file in frontend commit done
  2. `fcf5748` — student dashoard dynamic dashboard commit done
  3. `3027c0a` — admin dashboard now i make the dynamic fully commit done
  4. `a478576` — about section configuration with Website preview page and main website display page commit done
  5. `504af93` — frontend integration of about section commit 1

---

## 3. Local Workspace Comparison

- **Local vs. Remote `origin/main`:** Exact SHA match (`dc0eead25e7cc58e83d3a3941970c27a98f5726e`).
- **Uncommitted Changes:** None (`git status --short` returned empty).
- **Existing Audit Reports Found in Repo Root:**
  - `PHASE_4F_INDEX_DECISION_AUDIT.md` (12/4/2026)
  - `PHASE_4F_FINAL_COMPLETION_REPORT.md` (12/4/2026) — notes Phase 4F was incomplete pending live DB backups/stats
  - `PHASE_5A_PRE_DEVELOPMENT_AUDIT.md` (12/4/2026)
  - `STUDENT_PORTAL_INSTITUTE_ISOLATION_AUDIT.md` / `IMPLEMENTATION_REPORT` / `TWO_INSTITUTE_REGRESSION_REPORT` (12/6/2026)
  - `WEBSITE_EDITOR_DATABASE_OWNERSHIP_AUDIT.md` / `INSTITUTE_ISOLATION_AUDIT` / `FINAL_AUDIT` / `COMPLETE_INSTITUTE_ISOLATION_REPORT` / `IMPLEMENTATION_REPORT` / `TWO_INSTITUTE_REGRESSION_REPORT` (12/6/2026)
- **No prior Phase 1/2/3 Backend Performance Audit report existed.**

---

## 4. Backend Architecture Findings

### Directory & Stack Summary
- **Runtime:** Node.js ES modules (`"type": "module"`), Express `^5.1.0`, Mongoose `^8.18.0` (`backend/package.json`).
- **Inventory:** 70 Mongoose models (`backend/src/models/`), ~80+ controllers, 20+ services, 60+ route files.
- **Static Query Inventory (105 files with DB operations across `controllers/` and `services/`):**
  - `.find()`: 239 | `.findOne()`: 409 | `.findById()`: 16 | `.aggregate()`: 52 | `$lookup`: 6
  - `.populate()`: 259 | `.lean()`: 435 | `.limit()`: 72 | `.skip()`: 45 | `$regex`/`new RegExp`: 66 | `.countDocuments()`: 110

### Confirmed Architectural Issues
1. **No Graceful Shutdown or Process Error Handlers** — `backend/src/server.js` (lines 14–38):
   - No `SIGTERM` / `SIGINT` listeners to close the HTTP server and Mongoose connection cleanly.
   - No `unhandledRejection` / `uncaughtException` handlers.
   - Hardcoded global DNS override `dns.setServers(["1.1.1.1", "8.8.8.8"])` (line 7) may interfere with private/corporate DNS or cloud resolver behavior.
2. **Global Body Limit & Unauthenticated Static Uploads** — `backend/src/app.js`:
   - `express.json({ limit: "12mb" })` applied globally to every route instead of per-route limits.
   - `app.use("/uploads", express.static(path.join(__dirname, "../uploads")))` serves all uploaded files publicly without authentication or institute scoping.
3. **In-Memory Rate Limiter Only** — `backend/src/app.js`:
   - `apiLimiter` uses default in-memory `MemoryStore` (300 requests / 15 min per IP), which resets on restart and does not share state across multiple backend replicas.
4. **Duplicate Error Handling & Verbose Logging** — `backend/src/app.js` (lines 775–807):
   - Duplicate `if (error.code === 11000)` block (dead code).
   - Logs full `error` object (`console.error("Full Error:", error)`) on duplicate-key errors.
   - Returns raw `error.message` to clients on unhandled 500 errors, risking internal detail disclosure in production.
   - Legacy commented-out routes and unused `import { verifyReceipt }` remain in `app.js`.
5. **Broken Lint Configuration** — `backend/package.json` defines `"lint": "eslint ."`, but `eslint.config.(js|mjs|cjs)` is missing (confirmed by ESLint 9.39.4 failure).
6. **Timezone Inconsistency (Confirmed Bug/Risk)** — `backend/src/controllers/dashboard.controller.js` (`getStartOfDay`/`getStartOfMonth`/`getStartOfYear`, lines 11–35) uses server local timezone (`setHours(0,0,0,0)`), while `backend/src/services/dashboardOverview.service.js` and `studentPortal.controller.js` explicitly use IST (`Asia/Kolkata`, `+05:30`).

---

## 5. MongoDB Query Performance Findings

### Confirmed Bottlenecks
1. **Unbounded `.find()` Without `.limit()` (32 files):**  
   Highest-risk files (excluding single-doc config lookups):
   - `controllers/pendingFeeReport.controller.js` (5 finds, 4 populates, 0 limits) — *also critical security leak*
   - `controllers/paymentReport.controller.js` (5 finds, 3 populates, 0 limits)
   - `controllers/batchReport.controller.js` (4 finds, 5 populates, 0 limits)
   - `controllers/courseReport.controller.js` (3 finds, 3 populates, 0 limits)
   - `controllers/feeReport.controller.js` (3 finds, 4 populates, 0 limits)
   - `controllers/studentExam.controller.js` (7 finds, 8 populates, 0 limits)
   - `services/liveClass/liveClassPolicy.service.js` (11 finds, 0 limits)
   - `services/studentOfficialDocument.service.js` (6 finds, 0 limits)
2. **N+1 Database Loops (Confirmed):**
   - `backend/src/controllers/leaveRequest.controller.js` (lines 451–484): executes `Attendance.updateOne`, `Attendance.create`, and `Attendance.findOne` sequentially inside a loop.
   - `backend/src/controllers/admission.controller.js` (lines 981, 1007, 1021): executes `StudentAdmission.findOne`, `StudentAdmission.create`, and `Payment.create` inside a loop.
   - `backend/src/services/documentIssuance.service.js` (lines 545, 1486, 1512, 1778, 1832): retry/lock loop issuing repeated DB queries (protected workflow — audit only).
   - `backend/src/controllers/platformInstitute.controller.js` (line 963): `Model.countDocuments` inside a loop across models.
3. **500-Branch Case-Insensitive `$regex` `$or` Scans** — `backend/src/controllers/studentImport.controller.js` (lines 285–300+):  
   Builds `$or` arrays of up to 500 anchored case-insensitive `$regex` conditions for both `rollNo` and `email`. Case-insensitive regexes bypass standard B-tree index lookups unless collation matches.
4. **Heavy Multi-Level `.populate()` & Redundant Populates:**
   - `paymentReport.controller.js`: 4-level populate (`student_id`, `admission_id` → `course_id`, `batch_id`) across ALL filtered payments before slicing.
   - `batchReport.controller.js`: re-populates `batch_id` and `course_id` on every admission even though `safeBatches` already contains them.
   - `courseReport.controller.js`: re-populates `course_id` (already in `courses`) and populates `batch_id` (unused in response), while also selecting large text fields (`description`, `syllabus`, `eligibility`) for every course before pagination.
5. **Leading-Wildcard / Unindexed `$regex` Searches (66 occurrences):**  
   `pendingFeeReport.controller.js` (9 fields `$or` regex), `attendanceReport.controller.js` (10 fields `$or` regex), `payment.controller.js` (5 regexes), `course.controller.js` (5 regexes), `support.controller.js` (5 regexes), `category.controller.js` (5 regexes). On large collections, `$or` with case-insensitive unanchored regex causes full collection scans per search.
6. **Non-Lean Auth Queries:**
   - `backend/src/middleware/auth.middleware.js` (`authenticate`, lines 68–76): `User.findOne(...).populate("assignedRole", ...)` runs without `.lean()`, and populates `assignedRole` even for `admin` and `student` roles where `requirePermission` does not use it.
   - `backend/src/middleware/platformAuth.middleware.js` (`authenticatePlatform`, line 50): `PlatformUser.findById(decoded.sub)` without `.lean()` or `.select()`.

---

## 6. Existing and Candidate Indexes

*No indexes were created, dropped, modified, or synced. All recommendations below are candidates derived from actual schema/query inspection and require live `explain("executionStats")` verification before Phase 2/3 changes.*

### A. Confirmed Missing `instituteId`-Leading Candidate Indexes (Paired with Observed Queries)

| Model (`backend/src/models/`) | Existing Relevant Indexes | Observed Query Shape | Candidate Index |
|---|---|---|---|
| `StudentAdmission.js` | `{ admission_date: -1, status: 1 }`; `{ instituteId: 1, idempotency_key: 1 }` (unique partial) | `dashboardOverview.service.js`, `dashboard.controller.js`, `feeReport.controller.js`, `studentPortal.controller.js` filter by `{ instituteId, status, admission_date }`, `{ instituteId, student_id }`, `{ instituteId, course_id }`, `{ instituteId, batch_id }` | `{ instituteId: 1, status: 1, admission_date: -1 }`, `{ instituteId: 1, student_id: 1, admission_date: -1 }`, `{ instituteId: 1, course_id: 1, status: 1 }`, `{ instituteId: 1, batch_id: 1, status: 1 }` |
| `Payment.js` | `{ student_id: 1, admission_id: 1 }`; `{ payment_date: -1 }`; `{ instituteId: 1, receipt_no: 1 }` (uniq); `{ instituteId: 1, admission_id: 1 }` (partial uniq) | `dashboard.controller.js`, `dashboardOverview.service.js`, `paymentReport.controller.js`, `studentPortal.controller.js` filter by `{ instituteId, status, payment_date }` and `{ instituteId, student_id, payment_date }` | `{ instituteId: 1, status: 1, payment_date: -1 }`, `{ instituteId: 1, student_id: 1, payment_date: -1 }` |
| `Notification.js` | `{ recipient: 1, isRead: 1, createdAt: -1 }`; `{ recipient: 1, createdAt: -1 }`; field `index: true` on `recipient`, `type`, `isRead` | `notification.controller.js` & `dashboardOverview.service.js` query `{ instituteId, recipient, isRead }` sorted by `{ createdAt: -1 }` | `{ instituteId: 1, recipient: 1, isRead: 1, createdAt: -1 }` |
| `Attendance.js` | `{ student_id: 1, attendance_date: 1 }` (uniq); `{ batch_id: 1, attendance_date: 1 }`; `{ course_id: 1, attendance_date: 1 }` | `dashboardOverview.service.js`, `attendanceReport.controller.js`, `studentPortal.controller.js` filter by `{ instituteId, attendance_date }` / `{ instituteId, student_id }` / `{ instituteId, batch_id, attendance_date }` | `{ instituteId: 1, attendance_date: -1, status: 1 }`, `{ instituteId: 1, student_id: 1, attendance_date: -1 }` |
| `Expense.js` | `{ expenseDate: -1, category: 1 }`; `{ createdAt: -1 }` | `dashboard.controller.js` & `dashboardOverview.service.js` match `{ instituteId, status: "Paid", expenseDate: { $gte, $lt } }` | `{ instituteId: 1, status: 1, expenseDate: -1 }` |
| `Student.js` | Text index; `{ instituteId: 1, rollNo: 1 }` (uniq); `{ instituteId: 1, email: 1 }` (uniq); field `status` | `dashboard.controller.js` counts `{ instituteId, status }` and `{ instituteId, createdAt }`; reports sort `{ firstName: 1, surname: 1 }` | `{ instituteId: 1, status: 1, createdAt: -1 }` |
| `Course.js` | Text index; `{ status: 1 }`; `{ courseCategory: 1 }`; `{ displayOrder: 1 }` | `dashboardOverview.service.js`, `courseReport.controller.js`, filters query `{ instituteId, status }` sorted by `{ displayOrder: 1, courseTitle: 1 }` | `{ instituteId: 1, status: 1, displayOrder: 1 }` |
| `HallTicket.js` | `{ exam_id: 1, student_id: 1 }` (partial uniq); `{ course_id: 1, examDate: 1 }`; global uniq `hallTicketNo` | `dashboardOverview.service.js` & `studentPortal.controller.js` query `{ instituteId, status: "Active", examDate: { $gte } }` and `{ instituteId, student_id, status, examDate }` | `{ instituteId: 1, status: 1, examDate: 1 }`, `{ instituteId: 1, student_id: 1, status: 1, examDate: 1 }` |
| `ExamResult.js` *(protected)* | `{ exam_id: 1, student_id: 1 }` (uniq); `{ course_id: 1, resultStatus: 1 }` | `dashboardOverview.service.js` queries `{ instituteId, resultStatus: "Published", attemptStatus: "Submitted" }` and `{ instituteId, attemptStatus: "InProgress" }` | `{ instituteId: 1, resultStatus: 1, attemptStatus: 1, percentage: -1 }` *(defer until protected review)* |
| `Assignment.js` | `{ course_id: 1, status: 1, dueAt: 1 }`; `{ batch_ids: 1, status: 1 }`; `{ createdAt: -1 }` | `dashboardOverview.service.js` & `studentPortal.controller.js` query `{ instituteId, status, dueAt }` and `{ instituteId, course_id, status }` | `{ instituteId: 1, status: 1, dueAt: 1 }`, `{ instituteId: 1, course_id: 1, status: 1 }` |
| `PracticeAttempt.js` | `{ student_id: 1, practiceTest_id: 1, createdAt: -1 }`; `{ status: 1, expiresAt: 1 }` | `dashboardOverview.service.js` queries `{ instituteId, status }` and `{ instituteId, startedAt: { $gte } }` | `{ instituteId: 1, status: 1 }`, `{ instituteId: 1, startedAt: -1 }` |
| `SupportTicket.js` | `{ student_id: 1, createdAt: -1 }`; `{ status: 1, priority: 1, createdAt: -1 }`; `{ category: 1, createdAt: -1 }`; `{ instituteId: 1, ticketNumber: 1 }` (uniq) | `dashboardOverview.service.js` aggregates `{ instituteId }` by `status` and sorts `{ createdAt: -1 }` | `{ instituteId: 1, status: 1, createdAt: -1 }`, `{ instituteId: 1, createdAt: -1 }` |
| `LeaveRequest.js` | `{ student_id: 1, status: 1, from_date: 1, to_date: 1 }` | `dashboardOverview.service.js` aggregates `{ instituteId }` by `status` and sorts `{ createdAt: -1 }` | `{ instituteId: 1, status: 1, createdAt: -1 }` |
| `AlertNotice.js` | `{ status: 1, startAt: 1, endAt: 1 }` | `studentPortal.controller.js` queries `{ instituteId, status: "Active", audience: "all", startAt: { $lte } }` | `{ instituteId: 1, status: 1, audience: 1, startAt: -1 }` |
| `User.js` | `email` (global uniq + redundant `index: true`); single-field indexes on `role`, `assignedRole`, `studentRecord`, `status` | `dashboard.controller.js` & `dashboardOverview.service.js` filter `{ instituteId, role, status }` and `{ instituteId, createdAt }` | `{ instituteId: 1, role: 1, status: 1 }` |

### B. Duplicate / Redundant Index Definitions Identified
- `User.js`: `email` has both `unique: true` and `index: true`.
- `InstituteLogo.js`: `version` has both `unique: true` and `index: true`.
- `Notification.js`: `recipient` has `index: true` plus two compound indexes starting with `recipient`.
- `CourseEnquiry.js`: `instituteId` has `index: true` plus `{ instituteId: 1, createdAt: -1 }`.
- `Note.js`: duplicates non-tenant `{ course_id, subject_id, status }` and `{ createdAt: -1 }` alongside `{ instituteId, ... }` equivalents, plus `instituteId: { index: true }`.
- Single-field `instituteId: { index: true }` redundant with leading-`instituteId` compound indexes in: `CertificateDesign.js`, `DocumentDesign.js`, `DocumentIssuance.js`, `DocumentIssuanceArtifact.js`, `DocumentVerification.js`, `GoogleDriveOAuthState.js`, `Lecture.js`, `LiveClass.js`, `LiveClassAttendance.js`, `PlatformAuditLog.js`, `SiteFavicon.js`.
- `HallTicket.js`: contains commented-out dead index definition.

### C. Global Unique Indexes Missing `instituteId` (Multi-Tenant Collision Risk)
- `User.js`: `email` (global unique — note: `auth.routes.js` comment indicates login currently resolves institute from globally unique email, so changing this requires coordinated auth redesign).
- `Category.js`: `{ categoryName: 1 }` (unique globally with case-insensitive collation).
- `InstituteLogo.js`: `version` (unique globally).
- `WebsiteBannerImage.js`: `version` (unique globally).
- `Certificate.js`: `exam_result_id`, `certificateNo`, `verificationCode` (global unique — `verificationCode` must stay globally unique for public lookup).
- `HallTicket.js`: `hallTicketNo` (global unique), `{ exam_id: 1, student_id: 1 }` (missing `instituteId` prefix).

---

## 7. API Performance Findings

| API Module | Key File(s) | Measured Static DB Queries / Call | Primary Bottleneck / Opportunity |
|---|---|---|---|
| **CORS & Tenant Resolution** | `app.js`, `resolveInstitute.middleware.js` | 2 `Institute` queries per request (non-allowlisted origins) | Add short-TTL in-memory cache keyed by normalized hostname/slug (invalidated on domain/status change). |
| **Auth Middleware** | `auth.middleware.js`, `platformAuth.middleware.js` | 1–2 queries per request (`User` + `assignedRole` populate) | Use `.lean()`, project only needed fields, skip `assignedRole` populate when `role !== "staff"`. |
| **Admin Dashboard Overview** | `dashboardOverview.service.js` | **34 parallel queries** (14 aggs, 11 populates) | Merge same-collection aggregations via `$facet` (`ExamResult` 3→1, `PracticeAttempt` 4→1, `StudentAdmission` 3→1, `Certificate` 3→1, `Note` 2→1, `Assignment` 3→1, `SupportTicket` 2→1, `LeaveRequest` 2→1, `Payment` 2→1) → reduces ~34 round trips to ~15. |
| **Admin Dashboard Legacy** | `dashboard.controller.js` | `summary`: 15 | `recent`: 1+2 pop | `fee-summary`: 2 | `pending-actions`: 2 | Duplicate queries across endpoints; server-local timezone mismatch. |
| **Student Dashboard** | `studentPortal.controller.js` (`getStudentDashboard`) | 4 sequential waves (~14+ DB ops + live-class service) | Unbounded `Assignment.find()`; duplicate `HallTicket` `find` + `countDocuments`; parallelize independent queries where safe. |
| **Pending Fee Report** | `pendingFeeReport.controller.js` | Filters: 3 unbounded | Report: 1–2 unbounded + 3–4 pop | **CRITICAL security leak** + full-collection memory load + JS `.slice()` pagination. Move filtering/summary/pagination to MongoDB aggregation (`$facet`). |
| **Fee Report** | `feeReport.controller.js` | Filters: 2 unbounded | Report: 1 unbounded + 3 pop | Move summary + pagination into MongoDB `$facet` aggregation; project minimal fields. |
| **Payment Report** | `paymentReport.controller.js` | Filters: 3 unbounded (ALL students!) | Report: 1–2 unbounded + 4-level pop | Avoid loading all students in filter dropdown; replace JS summary/pagination with `$facet` aggregation. |
| **Batch Report** | `batchReport.controller.js` | Filters: 2 unbounded | Report: 2 unbounded + 4 pop | Remove redundant `batch_id`/`course_id` populates; compute admission totals via `$group` aggregation. |
| **Course Report** | `courseReport.controller.js` | Report: 3 distinct/find + 1 unbounded courses + 1 unbounded admissions + 3 pop | Stop fetching `description`/`syllabus`/`eligibility` in list/report; drop redundant `course_id` and unused `batch_id` populates; don't re-run filter options on every page change. |
| **Attendance Report** | `attendanceReport.controller.js` | 7 parallel queries (5 aggs + 1 find + 1 count) | Consolidate overlapping `Attendance.aggregate` pipelines using `$facet`; add pagination to `studentBreakdown`. |
| **Notifications** | `notification.controller.js` | `getNotifications`: 3 | `unread-count`: 1 | When `unreadOnly === "true"`, `total` and `unreadCount` execute identical `countDocuments` twice. Add `instituteId` guard and leading `instituteId` index. |
| **Student Import** | `studentImport.controller.js` | 2 massive `$or` regex queries (up to 500 branches each) | Replace regex `$or` with case-insensitive collation `$in` matching backed by `{ instituteId: 1, rollNo: 1 }` / `{ instituteId: 1, email: 1 }`. |
| **Leave Requests** | `leaveRequest.controller.js` | N+1 loop (`updateOne`/`create`/`findOne` per day) | Replace per-day DB calls with `Attendance.bulkWrite()`. |
| **Admissions** | `admission.controller.js` | N+1 loop (lines 981–1021) | Potential batching/transaction review; preserve ledger integrity. |
| **Assignments / Practice / Live Classes / Lecture / Notes** | High query density files (9–53 query calls per file) | Static counts: `assignment` 53, `practice` 43, `liveClass.service` 35, `notes` 23 | Audit only / candidate for targeted Phase 2 profiling with live explain plans. *(Live Class & Protected workflows must not change behavior.)* |

*Modules inspected statically via inventory scans (Certificates, Document Studio, Document Issuance/Verification, Google Drive, Website Editor, Support/HelpDesk, Platform Admin):* No missing-`instituteId` flag outside `pendingFeeReport.controller.js` and the three protected Exam/QuestionBank controllers. Protected modules were not modified.

---

## 8. Multi-Institute Security Findings

1. **CRITICAL — Confirmed Cross-Institute Exposure in `backend/src/controllers/pendingFeeReport.controller.js`:**
   - `getPendingFeeReportFilters` (lines 67–98): `Course.find({})`, `Batch.find({})`, `Student.find({})` — **no `instituteId` filter**. Returns every institute's courses, batches, and students (including `rollNo`, `firstName`, `surname`, `fatherName`, `mobile`, `alternateMobile`, `email`).
   - `getPendingFeeReport` (lines 101–471): `filter = {}` — **no `instituteId` filter** on `Student.find({ $or: [...] })` or `StudentAdmission.find(filter)`. Unscoped `.populate()` on `student_id`, `course_id`, `batch_id`. Any authorized user of Institute A hitting `/api/reports/pending-fees` or `/api/reports/pending-fees/filters` can read fee balances and PII of Institute B.
2. **Untrusted `instituteId` Input Check:**  
   Automated scan across all `controllers/`, `services/`, and `middleware/` found **0** occurrences of `req.body.instituteId`, `req.query.instituteId`, `req.params.instituteId`, or arbitrary `req.headers[...institute...]`. Institute context flows from `resolveInstitute` middleware into `req.institute.instituteId`.
3. **Protected Controllers Flagged Without `instituteId` Reference (Audit Only — DO NOT MODIFY):**
   - `backend/src/controllers/examResult.controller.js`
   - `backend/src/controllers/examResultReview.controller.js`
   - `backend/src/controllers/subjectQuestionBank.controller.js`
   *(Listed strictly for owner awareness; modifying these is prohibited.)*
4. **Defense-in-Depth Gaps — 21 String-Form `.populate("field", ...)` Without `match: { instituteId }`:**
   - `payment.controller.js` (4), `pendingFeeReport.controller.js` (4), `expense.controller.js` (3), `dashboard.controller.js` (2: `getRecentAdmissions`), `course.controller.js` (1), `examAccess.controller.js` (1), plus protected `examResult.controller.js` (3) and `examResultReview.controller.js` (3).
5. **Global Unique Constraints Risk:**  
   `Category.categoryName`, `InstituteLogo.version`, and `WebsiteBannerImage.version` can cause cross-institute duplicate-key collisions (DoS/blocked creation when Institute B uses a name/version already used by Institute A).
6. **Public Unauthenticated `/uploads` Directory:**  
   `app.js` serves uploaded files directly at `/uploads/*` without auth or institute isolation (anyone with a filename URL can access it).
7. **Platform Admin Separation:**  
   Verified intact: `app.use("/api/platform", platformRoutes)` is mounted **before** `app.use(resolveInstitute)` and uses separate `PLATFORM_JWT_ACCESS_SECRET` with issuer/audience checks in `platformAuth.middleware.js`.

---

## 9. Authentication and Middleware Findings

- `backend/src/routes/auth.routes.js`: **No dedicated rate limiter** on `/login`, `/register`, `/forgot-password`, `/reset-password` (shares global 300 req / 15 min IP limit).
- `backend/src/middleware/auth.middleware.js`: Properly verifies JWT `type === "access"`, checks `decoded.instituteId === req.institute.instituteId`, verifies institute `active`/`ready`, loads `User` scoped by `instituteId`, and checks `user.status === "active"`. Performance gap: always populates `assignedRole` and does not use `.lean()`.
- `backend/src/middleware/permission.middleware.js`: Properly checks `admin` bypass and `staff` `assignedRole.permissions` loaded from DB (never trusts frontend permissions).
- `backend/src/middleware/resolveInstitute.middleware.js`: Properly validates signed edge proxy headers (when strict mode enabled), rejects forged/expired headers, enforces custom domain verification/routing/SSL status. Performance gap: uncached MongoDB `Institute` lookup on every request.
- `backend/src/middleware/platformAuth.middleware.js`: Separate secret, issuer `ems-platform`, audience `ems-platform-admin`, checks `super_admin` and `active`. Performance gap: missing `.lean()`.

---

## 10. Dashboard and Notification Findings

- **Admin Dashboard (`/api/dashboard/overview`):** 34 parallel MongoDB queries per request; strong candidate for `$facet` consolidation and short-TTL per-institute cache (e.g., 15–60s) in Phase 4.
- **Admin Dashboard (legacy endpoints):** `summary` (15 queries), `recent-admissions` (1 + 2 unscoped populates), `fee-summary` (2 aggs), `pending-actions` (2 queries). Significant overlap with `/overview` and server-local timezone discrepancy.
- **Student Dashboard (`/api/student-portal/dashboard`):** 4 sequential waves; unbounded `Assignment.find()`; duplicate `HallTicket` query + count.
- **Notifications (`/api/notifications`):**
  - `getNotifications` runs duplicate `countDocuments` when `unreadOnly === "true"`.
  - Missing explicit `if (!req.institute?.instituteId)` guard before DB queries.
  - `Notification.js` lacks `{ instituteId: 1, recipient: 1, isRead: 1, createdAt: -1 }` compound index.
  - Potential frontend polling overhead for `/unread-count` was **NOT TESTED** in this backend-only audit.

---

## 11. Database Connection Findings

- **`backend/src/config/db.js` (lines 1–18):**
  - Calls `await mongoose.connect(process.env.MONGO_URI)` with **no options object** (`maxPoolSize`, `minPoolSize`, `serverSelectionTimeoutMS`, `socketTimeoutMS`, `connectTimeoutMS`, `maxIdleTimeMS` all left at Mongoose/driver defaults).
  - No event listeners for `error`, `disconnected`, `reconnected`, or `close`.
  - Calls `process.exit(1)` on initial connection failure.
- **`backend/src/config/platformDb.js` (lines 1–54):**
  - Shares the default Mongoose connection (`mongoose.connection`). (Note: historical `PHASE_4F_FINAL_COMPLETION_REPORT.md` referenced an older `PLATFORM_MONGO_URI` setup; current code uses `MONGO_URI` on the single shared connection.)
  - Sets `serverSelectionTimeoutMS: 10000` only in fallback `connectPlatformDB()`.

---

## 12. Prioritized Issue List

### Critical (P0)
1. **Cross-institute data leak** in `pendingFeeReport.controller.js` (`getPendingFeeReportFilters`, `getPendingFeeReport`).

### High (P1)
2. Missing `instituteId`-leading compound indexes on high-traffic multi-tenant models (`StudentAdmission`, `Payment`, `Notification`, `Attendance`, `Expense`, `Student`, `Course`, `HallTicket`, `Assignment`, `PracticeAttempt`, `SupportTicket`, `LeaveRequest`, `AlertNotice`, `User`).
3. Global unique constraints risking cross-institute collisions (`Category.categoryName`, `InstituteLogo.version`, `WebsiteBannerImage.version`, `HallTicket`).
4. Unbounded report queries + JS-side summary & `.slice()` pagination (`feeReport`, `paymentReport`, `pendingFeeReport`, `batchReport`, `courseReport`, `attendanceReport`).
5. No MongoDB connection pool configuration, listeners, or graceful shutdown (`db.js`, `server.js`).
6. Uncached per-request `Institute` lookups in CORS (`app.js`) and `resolveInstitute.middleware.js`.
7. Dashboard query fan-out (34 queries in `dashboardOverview.service.js`, 4 waves + unbounded `Assignment.find()` in `studentPortal.controller.js`).

### Medium (P2)
8. Missing dedicated brute-force rate limiter on `/api/auth/*` (`auth.routes.js`).
9. 21 string-form `.populate()` calls without `match: { instituteId }` (defense-in-depth).
10. Auth middleware missing `.lean()` and unconditionally populating `assignedRole` (`auth.middleware.js`, `platformAuth.middleware.js`).
11. N+1 write/read loops in `leaveRequest.controller.js` (lines 451–484) and `admission.controller.js` (lines 981–1021).
12. Up to 500-branch case-insensitive `$regex` `$or` duplicate checks in `studentImport.controller.js`.
13. Duplicate `countDocuments` when `unreadOnly === "true"` and missing `instituteId` guard in `notification.controller.js`.
14. Redundant/duplicate index definitions across 15+ models.
15. Global `express.json({ limit: "12mb" })`, duplicate `11000` block, raw `error.message` leakage in `app.js`, and public `/uploads` static serving.
16. Timezone mismatch in `dashboard.controller.js` (server local vs. IST).
17. Missing `eslint.config.*` breaking `npm run lint`.

### Low (P3)
18. Dead commented-out code and unused `import { verifyReceipt }` in `app.js`, commented-out index in `HallTicket.js`.
19. In-memory `express-rate-limit` store (single-instance only).
20. Hardcoded `dns.setServers(["1.1.1.1", "8.8.8.8"])` in `server.js`.
21. Redundant `getCourseReport` filter-option queries executed on every pagination request.

---

## 13. Recommended Implementation Order (Future Phases — Requires Approval)

1. **Immediate Security Fix (Phase 2A):** Scope `pendingFeeReport.controller.js` strictly by `req.institute.instituteId` (including `match: { instituteId }` on all `.populate()` calls) + add two-institute isolation test.
2. **Core Stability & Middleware (Phase 2B):**
   - Configure Mongoose connection pooling, timeouts, event listeners (`db.js`) and graceful shutdown (`server.js`).
   - Add short-TTL cache for `Institute` lookup in `resolveInstitute` / CORS (with explicit invalidation hook).
   - Optimize `auth.middleware.js` and `platformAuth.middleware.js` (`.lean()`, conditional `assignedRole` populate).
   - Add dedicated auth route rate limiter (`auth.routes.js`), clean up duplicate `11000` block & error sanitization (`app.js`).
3. **Query & Report Optimization (Phase 2C):**
   - Convert `pendingFeeReport`, `feeReport`, `paymentReport`, `batchReport`, `courseReport`, and `attendanceReport` to MongoDB `$facet` aggregations with DB-side pagination and minimal projections.
   - Replace N+1 loops in `leaveRequest.controller.js` with `bulkWrite()`.
   - Replace 500-branch `$regex` `$or` in `studentImport.controller.js` with collation-aware `$in`.
   - Fix duplicate `countDocuments` and missing `instituteId` guard in `notification.controller.js`.
   - Add `match: { instituteId }` to remaining unprotected string-form `.populate()` calls.
4. **Index Strategy & Live Validation (Phase 3):**
   - Capture live MongoDB Atlas `explain("executionStats")` and `$indexStats` on a staging/read-only replica.
   - Add approved `instituteId`-leading compound indexes carefully (one collection at a time, never blind `syncIndexes()`).
   - Plan safe migration for global unique constraints (`Category`, `InstituteLogo`, `WebsiteBannerImage`).
5. **Dashboard & Notification Optimization (Phase 4):**
   - Consolidate `dashboardOverview.service.js` aggregations using `$facet` and align `dashboard.controller.js` to IST.
   - Bound `Assignment.find()` and eliminate duplicate `HallTicket` count in `studentPortal.controller.js`.
   - Evaluate short-TTL caching for dashboard summaries.

---

## 14. Exact Files & Functions Potentially Requiring Future Optimization

- `backend/src/controllers/pendingFeeReport.controller.js` (`getPendingFeeReportFilters`, `getPendingFeeReport`) — **P0**
- `backend/src/config/db.js` (`connectDB`)
- `backend/src/server.js` (`startServer`, graceful shutdown)
- `backend/src/app.js` (`isRegisteredInstituteOrigin`, error handler, body limit, rate limiter, `/uploads`)
- `backend/src/middleware/resolveInstitute.middleware.js` (`resolveHostInstitute`, `resolveInstitute`)
- `backend/src/middleware/auth.middleware.js` (`authenticate`)
- `backend/src/middleware/platformAuth.middleware.js` (`authenticatePlatform`)
- `backend/src/routes/auth.routes.js` (rate limiters for `/login`, `/register`, `/forgot-password`, `/reset-password`)
- `backend/src/services/dashboardOverview.service.js` (`buildDashboardOverview`)
- `backend/src/controllers/dashboard.controller.js` (`getDashboardSummary`, `getRecentAdmissions`, `getFeeSummary`, `getPendingActions`)
- `backend/src/controllers/studentPortal.controller.js` (`getStudentDashboard`)
- `backend/src/controllers/notification.controller.js` (`getNotifications`, `getUnreadCount`, `markNotificationAsRead`, `markAllNotificationsAsRead`, `deleteNotification`)
- `backend/src/controllers/feeReport.controller.js` (`getFeeReport`, `getFeeReportFilters`)
- `backend/src/controllers/paymentReport.controller.js` (`getPaymentReport`, `getPaymentReportFilters`)
- `backend/src/controllers/batchReport.controller.js` (`getBatchReport`, `getBatchReportFilters`)
- `backend/src/controllers/courseReport.controller.js` (`getCourseReport`)
- `backend/src/controllers/attendanceReport.controller.js` (`getAttendanceReport`)
- `backend/src/controllers/leaveRequest.controller.js` (lines 451–484 loop)
- `backend/src/controllers/admission.controller.js` (lines 981–1021 loop)
- `backend/src/controllers/studentImport.controller.js` (`importStudents`)
- `backend/src/controllers/payment.controller.js` (4 string-form `.populate()` calls)
- `backend/src/controllers/expense.controller.js` (3 string-form `.populate()` calls)
- `backend/src/controllers/course.controller.js` (1 string-form `.populate()` call)
- `backend/src/controllers/examAccess.controller.js` (1 string-form `.populate()` call)
- `backend/src/models/` (`StudentAdmission.js`, `Payment.js`, `Notification.js`, `Attendance.js`, `Expense.js`, `Student.js`, `Course.js`, `HallTicket.js`, `Assignment.js`, `PracticeAttempt.js`, `SupportTicket.js`, `LeaveRequest.js`, `AlertNotice.js`, `User.js`, `Category.js`, `InstituteLogo.js`, `WebsiteBannerImage.js`, `CourseEnquiry.js`, `Note.js`)

*(Strictly protected modules excluded from any modification plan: `examResult.controller.js`, `examResultReview.controller.js`, `subjectQuestionBank.controller.js`, Certificate, Document Studio, My Documents, Google Meet/Live Class, Google Drive, Domain Management, Website Editor.)*

---

## 15. Existing Test Coverage and Test Results

- **Total test files present in `backend/test/`:** 40 test files (mix of unit & integration tests).
- **Safe unit tests executed in this read-only audit:**
  ```
  node --test test/dashboardOverview.unit.test.js
    test/certificatePdfStorage.unit.test.js
    test/documentFingerprint.unit.test.js
    test/documentIssuanceContext.unit.test.js
    test/lectureManagement.unit.test.js
    test/lectureProgressAndReports.unit.test.js
    test/lectureStreamingOptimization.unit.test.js
    test/studentLecturePlayback.unit.test.js
  ```
  - **Result:** `45 tests | 45 pass | 0 fail | 0 skipped | duration: 14,892.5 ms`
- **ESLint Check (`npx --no-install eslint ...`):**
  - **Result:** **FAILED** — `ESLint 9.39.4: ESLint couldn't find an eslint.config.(js|mjs|cjs) file.`

---

## 16. Measurements Collected vs. Measurements NOT TESTED

### Collected (Evidence-Backed)
- Exact Git commit SHA & clean working tree verification.
- Complete static inventory of all 70 Mongoose models and their schema/field index definitions.
- Static query density & anti-pattern counts across all 105 DB-touching controller/service files.
- Full `instituteId` scoping & string-form `.populate()` audit.
- Safe backend unit-test run (45/45 passed).
- ESLint configuration check (failed — missing config).

### NOT TESTED (Explicitly Deferred — No Production DB Access)
- Live MongoDB Atlas `explain("executionStats")` plans.
- Live `$indexStats` usage counts and collection sizes/document counts.
- Actual API response-time percentiles (p50/p95/p99), throughput, and memory profiles under load.
- Integration tests requiring a live MongoDB database.
- Frontend network polling frequency for notifications/dashboards.

---

## 17. Risks and Dependencies

- **Multi-Tenant Index Migration Risk:** Adding unique compound indexes or dropping redundant indexes on a shared production database must be preceded by duplicate-data audits and backup verification (consistent with `PHASE_4F_FINAL_COMPLETION_REPORT.md`).
- **Global `User.email` Uniqueness Dependency:** `backend/src/routes/auth.routes.js` resolves institute during `/login` from globally unique email. Changing `User.email` to `{ instituteId, email }` requires a coordinated auth flow change.
- **API Response Compatibility:** Converting report controllers from JS-side calculation to MongoDB `$facet` aggregations must preserve exact JSON shapes, rounding (`toFixed(2)`), status buckets, and pagination metadata.
- **In-Memory Cache Invalidation:** Caching `Institute` lookups in `resolveInstitute` / CORS requires short TTLs and/or explicit invalidation on domain/status/provisioning updates so suspended institutes are blocked promptly.

---

## 18. Explicit Confirmation of Read-Only Compliance

- **No backend application source code was modified.**
- **No frontend file was modified.**
- **No CSS file, declaration, selector, import, or configuration was modified.**
- **No database record, index, or migration was created, modified, or executed.**
- **No Git commit, push, merge, reset, stash, clean, checkout, pull, or switch was executed.**
- **Only this new report file (`EMS_BACKEND_PHASE_1_COMPLETE_AUDIT_REPORT.md`) was created.**

---

## 19. Final Status

**PARTIAL** — Phase 1 static architecture, multi-institute security, query/index, and safe unit-test audits are **complete**. Live database metrics, MongoDB `explain()` plans, runtime API benchmarks, and DB-backed integration tests are **NOT TESTED** as required by the read-only production safety constraints.

**Next Step:** Awaiting explicit user review and approval before beginning Phase 2.
