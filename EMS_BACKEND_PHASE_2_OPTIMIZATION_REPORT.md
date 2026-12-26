# EMS BACKEND & DATABASE OPTIMIZATION — PHASE 2 OPTIMIZATION REPORT

**Date:** 2026-12-26  
**Repository:** `https://github.com/aman5j/education-management-system-project`  
**Branch:** `main`  
**Baseline Commit Inspected:** `4586337ec01e4ba5a834ea0130b0ae23ee6222a7` (`phase 1 backend optimijation done`)  
**Final Status:** **PASS** *(all scoped Phase 2 P0 tenant-isolation fixes, report query/aggregation optimizations, safe N+1 `bulkWrite` optimization, syntax checks, and 95/95 backend unit tests passed; live MongoDB `explain("executionStats")` and production runtime benchmarks remain unmeasured as no production DB was queried)*

---

## 1. Exact GitHub Commit Inspected

- **Local `HEAD` SHA:** `4586337ec01e4ba5a834ea0130b0ae23ee6222a7`
- **Remote `origin refs/heads/main` SHA:** `4586337ec01e4ba5a834ea0130b0ae23ee6222a7`
- **Commit Message:** `phase 1 backend optimijation done`

## 2. Local Workspace Comparison

- **Local vs. GitHub `main`:** Exact SHA match (`4586337ec01e4ba5a834ea0130b0ae23ee6222a7`).
- **Pre-existing Uncommitted Changes:** None (`git status --short` was empty before Phase 2 edits).

## 3. Exact Files Inspected

- `EMS_BACKEND_PHASE_1_COMPLETE_AUDIT_REPORT.md`
- `backend/src/controllers/pendingFeeReport.controller.js`
- `backend/src/controllers/feeReport.controller.js`
- `backend/src/controllers/paymentReport.controller.js`
- `backend/src/controllers/batchReport.controller.js`
- `backend/src/controllers/courseReport.controller.js`
- `backend/src/controllers/attendanceReport.controller.js`
- `backend/src/controllers/leaveRequest.controller.js`
- `backend/src/controllers/admission.controller.js` *(inspected only; transaction retry loop verified and deliberately left unchanged)*

## 4. Exact Files Modified / Added

### Modified (7 backend controllers only)
1. `backend/src/controllers/pendingFeeReport.controller.js`
2. `backend/src/controllers/feeReport.controller.js`
3. `backend/src/controllers/paymentReport.controller.js`
4. `backend/src/controllers/batchReport.controller.js`
5. `backend/src/controllers/courseReport.controller.js`
6. `backend/src/controllers/attendanceReport.controller.js`
7. `backend/src/controllers/leaveRequest.controller.js`

### Added (tests + report only)
- `backend/test/reportOptimization.unit.test.js`
- `EMS_BACKEND_PHASE_2_OPTIMIZATION_REPORT.md`

## 5. P0 Tenant-Isolation Fix Details (`pendingFeeReport.controller.js`)

- Added `getInstituteObjectId(req)` and `requireInstituteObjectId(req, res)`:
  - Reads institute identity strictly from `req.institute?.instituteId` (never from `body`, `query`, `params`, or arbitrary headers).
  - Returns HTTP `403` (`"Institute context is missing or invalid."`) when missing or invalid.
- **`getPendingFeeReportFilters`:**
  - Scoped `Course.find({ instituteId })`, `Batch.find({ instituteId })`, and `Student.find({ instituteId })`.
  - Scoped `Batch` course population via `match: { instituteId }`.
  - Excluded batches whose `course_id` resolved to `null` (cross-institute/orphan protection).
- **`getPendingFeeReport`:**
  - Replaced unscoped `Student.find({ $or: [...] })` + unscoped `StudentAdmission.find(filter)` + unscoped `.populate()` calls with a tenant-scoped MongoDB aggregation pipeline:
    - First stage `$match` enforces `instituteId` on `StudentAdmission`.
    - Filters `_remainingAmount > 0` before any `$lookup`.
    - Joins `students`, `courses`, and `batches` using `$lookup` sub-pipelines that each enforce `instituteId`.
    - Preserves partial case-insensitive search across all 9 student fields (`firstName`, `surname`, `fatherName`, `rollNo`, `mobile`, `alternateMobile`, `email`, `address`, `pincode`) directly on the joined student object, eliminating any unbounded `$in` ID array.

## 6. Before-and-After Query Architecture

| Controller | Before | After |
|---|---|---|
| `pendingFeeReport.controller.js` | Unscoped `Student.find` (optional) + unbounded `StudentAdmission.find` + 3 unscoped `.populate()` + JS filter/summary/slice | **1** tenant-scoped `$facet` aggregation (2 only if caller requests `page > totalPages`); `courses`/`batches` `$lookup` run **only** on paginated rows |
| `feeReport.controller.js` | Unbounded `StudentAdmission.find` + 3 `.populate()` + JS summary/slice | **1** tenant-scoped `$facet` aggregation (2 only for out-of-range page clamping); `students`/`courses`/`batches` `$lookup` run **only** on paginated rows |
| `paymentReport.controller.js` | Optional `StudentAdmission.find` + unbounded `Payment.find` + 4-level `.populate()` + JS summary/mode/slice | Optional `StudentAdmission.find` + **1** tenant-scoped `$facet` aggregation (`summary`, `paymentModeSummary`, `rows`); 4-level `$lookup` run **only** on paginated rows |
| `batchReport.controller.js` | `Batch.find` + unbounded `StudentAdmission.find` + 3 `.populate()` (including redundant `course_id`/`batch_id`) + JS loop | `Batch.find` + **1** tenant-scoped `StudentAdmission.aggregate` `$facet` (`byBatch`, `uniqueStudents`) with no redundant populates |
| `courseReport.controller.js` | 3 filter queries + `Course.find` + unbounded `StudentAdmission.find` + 3 `.populate()` (redundant `course_id`, unused `batch_id`) + JS loop | 3 filter queries + `Course.find` + **1** tenant-scoped `StudentAdmission.aggregate` `$facet` (`byCourse`, `uniqueStudents`) with no redundant/unused populates |
| `attendanceReport.controller.js` | **7** DB calls (5 overlapping `Attendance.aggregate` + `find` + `countDocuments`) | **2** DB calls (**1** consolidated `$facet` aggregation + paginated `Attendance.find`) |
| `leaveRequest.controller.js` (`reviewLeaveRequest`) | `Attendance.find` + per-day loop (`updateOne` / `create` / `findOne` on `11000`) | `Attendance.find` + **1** `Attendance.bulkWrite(..., { ordered: false })` + single batched `Attendance.find({ ..., $in: duplicateDates })` only if a concurrent `11000` occurs |

## 7. Database-Side Pagination and Aggregation Details

- `pendingFeeReport`, `feeReport`, and `paymentReport` compute complete filtered summaries across the full matched dataset in the `$facet.summary` branch while applying `$sort`, `$skip`, `$limit`, and display `$lookup`s solely in the `$facet.rows` branch.
- Out-of-range page clamping (`safePage = totalPages > 0 ? Math.min(page, totalPages) : 1`) is preserved via a single targeted fallback page query only when `totalPages > 0 && page > totalPages`.
- `attendanceReport` uses `totals.totalRecords` from the `$facet` result as `pagination.total`, eliminating the separate `countDocuments(filter)` call.

## 8. Fee Calculation and Summary Verification

- `pendingFeeReport`: `_finalAmount = max(final_amount || 0, 0)`, `_paidAmount = max(paid_amount || 0, 0)`, `_remainingAmount = max(_finalAmount - _paidAmount, 0)`, filtered by `_remainingAmount > 0`, `payment_status` = `"Unpaid"` if `paidAmount <= 0` else `"Partial"`.
- `feeReport`: preserves `Paid` (`finalAmount > 0 && paidAmount >= finalAmount`), `Partial` (`paidAmount > 0`), `Unpaid`, `index = startIndex + i + 1`, and `.toFixed(2)` rounding on all totals/rows.
- `paymentReport`: preserves `Verified`, `Pending`, `Overdue`, `Failed` sums and 4-mode `paymentModeSummary` (`Cash`, `UPI`, `Card`, `Bank Transfer`).
- `batchReport` / `courseReport`: preserve admission status buckets, unique student counts, occupancy percentage, and `.toFixed(2)` rounding.

## 9. N+1 Query Changes

- **`leaveRequest.controller.js` (`reviewLeaveRequest`):** Converted per-day `Attendance.updateOne` / `Attendance.create` loop into a single `Attendance.bulkWrite(bulkOps, { ordered: false })`. Preserves `status: "Absent"` guard for updates, `Present`/`Late` pre-check conflict detection, and concurrent `11000` race-conflict `409` handling (batched to one `Attendance.find` for `duplicateDates` only when a `11000` occurs).
- **`admission.controller.js` (lines 970–1060):** Verified to be a **3-attempt MongoDB transaction retry loop** (`maxReceiptAttempts = 3`) protecting atomic `StudentAdmission` + initial `Payment` ledger creation and receipt-number uniqueness. **Deliberately left unchanged** to protect transaction semantics and financial integrity.

## 10. API Compatibility Verification

All existing response keys, nesting, HTTP status codes, validation messages, filter parameters, date boundaries, search fields, sorting, tie-breaking, and pagination metadata are preserved across all 7 modified controllers.

## 11. Tenant-Isolation Test Results

New unit test file: `backend/test/reportOptimization.unit.test.js` (`10/10` passed):
- Missing/invalid `req.institute` rejected with `403` on `pendingFeeReport`, `feeReport`, `paymentReport`, `attendanceReport`.
- Untrusted `req.query.instituteId` ignored on `getPendingFeeReportFilters` and `getPendingFeeReport`.
- All `Course.find`, `Batch.find`, `Student.find`, `Batch.populate`, and `$lookup` sub-pipelines verified to scope by `req.institute.instituteId`.
- Orphan/cross-institute batch filtered out in `getPendingFeeReportFilters`.
- Partial student search verified across all 9 fields without an unbounded `$in` array.
- Out-of-range page clamping and empty-result behavior verified.
- `reviewLeaveRequest` `bulkWrite` batching and concurrent `11000` → `409` conflict path verified.

*Bug caught & fixed during testing:* `attendanceReport.controller.js` initially destructured `const [aggResult, records] = ...` instead of `const [[aggResult], records] = ...` for `Attendance.aggregate(...)`. Caught immediately by `attendanceReport consolidates breakdowns into a single $facet aggregate call`, fixed, and re-verified (`10/10` pass, full suite `95/95` pass).

## 12. Full Backend Unit-Test Results

Command executed: `Set-Location backend; node --test test/*.unit.test.js`
- **Result:** `tests 95 | suites 0 | pass 95 | fail 0 | cancelled 0 | skipped 0 | todo 0 | duration_ms 29709.1872`
- **Syntax checks (`node --check`):** Passed on all 7 modified controllers (`ALL_SYNTAX_OK`).

## 13. Lint Results

- Not executed/modified: Phase 1 confirmed `backend/` uses ESLint 9.39.4 without an `eslint.config.(js|mjs|cjs)` file. Per Phase 2 instructions, no unrelated lint configuration changes were created.

## 14. Measured Performance Results

- **Static query-count reduction (verified in code/tests):**
  - `attendanceReport.controller.js`: **7 DB queries → 2 DB queries** per request.
  - `leaveRequest.controller.js` (`reviewLeaveRequest`): **1 + N writes** (for N-day leave) → **1 + 1 `bulkWrite`** (plus 1 batched check only on `11000` collision).
  - `pendingFeeReport`, `feeReport`, `paymentReport`: full-collection `.populate()` hydration replaced by paginated `$lookup` (max `limit` ≤ 50 docs).
- **Live runtime latency / memory / MongoDB Atlas explain timings:** **NOT TESTED** (no connection to production MongoDB Atlas).

## 15. Expected but Unmeasured Improvements

- Significant Node.js heap reduction and GC pressure drop on large institutes for all 5 financial/academic reports.
- Faster `attendanceReport` response times from eliminating 4 redundant collection/index scans and `countDocuments`.
- Faster multi-day leave approval from batching attendance updates/inserts into a single `bulkWrite`.

## 16. Indexes Deliberately Not Changed

No Mongoose schema indexes were added, modified, dropped, or synced (`syncIndexes()` was never run). Candidate indexes identified in Phase 1 (e.g., `instituteId`-leading compound indexes on `StudentAdmission`, `Payment`, `Attendance`, `Notification`, `Course`, `Batch`, and global unique constraints) remain deferred for live MongoDB Atlas `explain("executionStats")` review in a later phase.

## 17. Risks and Remaining Limitations

- `$lookup` inside `pendingFeeReport`, `feeReport`, `paymentReport`, `batchReport`, `courseReport`, and `attendanceReport` benefits strongly from `instituteId`-leading indexes on `StudentAdmission`, `Payment`, `Attendance`, and joined collections (deferred to Phase 3).
- `pendingFeeReport.controller.js` partial case-insensitive regex search across 9 student fields still requires scanning the institute's admissions/students for the matching search term, though it no longer builds an unbounded `$in` ID array.
- `getPendingFeeReportFilters` and `getPaymentReportFilters` still return full institute-scoped filter dropdown lists (courses, batches, students) to preserve existing frontend dropdown contracts.
- DB-backed integration tests were not executed against production MongoDB.

## 18. Protected Workflows Left Untouched

- Middleware & infrastructure: `auth.middleware.js`, `resolveInstitute.middleware.js`, `app.js`, `db.js`, `server.js`, edge proxy, JWT architecture.
- Dashboards & notifications: `dashboardOverview.service.js`, `dashboard.controller.js`, `studentPortal.controller.js`, `notification.controller.js`.
- Protected workflows: Exam Results, Exam Result Review, Subject Question Bank, Certificate issuance/verification, Document Studio, My Documents, Google Meet/Live Class, Google Drive, Domain Management, Website Editor, and `admission.controller.js`.

## 19. CSS & Frontend Byte-for-Byte Protection Verification

Verified via `git status --short` and `git diff --stat`: **0** files under `frontend/` and **0** CSS files were modified, deleted, moved, or touched.

## 20. Git Safety Confirmation

No `git commit`, `git push`, `git merge`, `git reset`, `git stash`, `git clean`, `git checkout`, `git pull`, or `git switch` command was executed. Branch remains `main`.

## 21. Final Status

**PASS** — All Phase 2 objectives completed safely with full unit-test verification (`95/95` pass), zero protected/frontend/CSS changes, and P0 tenant-isolation resolved. Stopping here for your review and explicit approval before Phase 3.
