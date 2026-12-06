# Student Portal Institute Isolation Audit

Date: 2026-12-06  
Baseline: current working tree before this task's edits (Git status was clean).

## Scope and architecture

Inspected the Student Portal routes, global institute middleware, authentication middleware, core dashboard/exam/support/leave/certificate controllers and models, account linking/login behavior, Student Portal services, and the Notes and Assignment controller query patterns used by Student Portal pages. Institute context is globally resolved in `app.js` after the separate platform route mount. Authentication then requires the JWT institute to match that trusted context and queries `User` by both user ID and institute ID.

The repository uses one application MongoDB connection architecture. This audit found no proposal or implementation for per-institute databases or a separate platform database. The resolution middleware uses the platform connection only to look up the registered institute/domain.

## Initial findings

| Area | Baseline finding | Status |
|---|---|---|
| Student exams | Linked Student was loaded by `_id` alone; ticket, ExamResult, ExamAccessRequest, Subject, and ticket populations lacked complete tenant scoping in several operations. New attempts omitted `instituteId`. | Fixes applied in this task |
| Dashboard | Main records already included institute scope, but populated Exam references had no tenant `match`. | Fixed |
| Support | Ticket/message/counter queries and aggregations were generally scoped; student and admin routes enforce role authorization. | No additional query gap found in reviewed operations |
| Leave | Student/admin requests, attendance queries, and writes were scoped. Reviewer is the authenticated institute-scoped user. Attendance creation included a duplicate object key for `instituteId`. | Duplicate removed |
| Certificates | Certificate reads/writes were scoped. Student list/PDF did not independently verify the linked Student record; certificate Course references were not verified at student access. | Fixed for list, PDF and share paths |
| Account linking | Both User and Student lookups use the trusted institute context; duplicate student links are checked in that institute. | No code change required |
| Login and email | Login selects email plus resolved institute. `User.email` has a global unique index; account creation also rejects an email already used globally. | Deliberately unchanged; see index/auth findings |
| Routes and middleware | Platform routes mount before `resolveInstitute`; Student Portal routes mount after it. Student routes require authentication and student role; account management routes require admin role. | Verified by source inspection |
| Frontend context | Student Portal service calls do not send `instituteId`; domain context is carried by the API origin and resolved by the backend. | Verified by source search |

## Index and data findings

- `User.email` is globally unique, while login is by `(email, trusted instituteId)`. This prevents the same email from being used in multiple institutes but makes email lookup unambiguous for legacy password-reset flows that search by email alone. Changing it to a compound index would require an account-data/index migration and a password-reset product decision; no such change was made.
- Student roll number and email have compound unique indexes with `instituteId`.
- Subject code has a compound unique index with `instituteId`.
- Support ticket number and support counter name have institute-scoped unique indexes.
- Certificate number, verification code, and `exam_result_id` are globally unique. These values are generated globally or point to globally unique MongoDB IDs in current code; no index change was made.
- Active HallTicket uniqueness is on `(exam_id, student_id)` with a partial status filter. ExamResult and ExamAccessRequest uniqueness use `(exam_id, student_id)`. MongoDB document IDs are globally unique, so these constraints do not permit an ID collision across tenants; adding institute ID would still be a migration and was not needed for query isolation.
- Several ownership fields default to `null` for legacy compatibility. Without live database access and verified ownership references, the number and ownership of historical records missing `instituteId` cannot be determined.
- Certificate model has no `admission_id` field. Certificate access can verify Student and Course ownership, but cannot verify a nonexistent Admission reference without changing the model/workflow.

## Safe historical-data migration plan

1. Take a database backup and export records with absent/null `instituteId` from each affected collection; do not update in place yet.
2. Map ownership only from independently verified, tenant-owned references (for example a tenant-owned Student plus matching tenant-owned Admission/Course/Exam). Do not infer ownership from names, email, or sequence numbers alone.
3. Have institute operators verify ambiguous rows. Keep unresolved rows quarantined from tenant-facing access.
4. Apply an idempotent, separately reviewed migration only to rows with a verified mapping. Record old values and migrated IDs in an audit file.
5. Verify per-collection counts, cross-reference consistency, and index build plans in staging before production. Preserve the pre-migration export for rollback; rollback only rows identified in the migration log.

No database migration or index operation was run as part of this task.

## Verification boundary

No production database, real institute records, or credentials were used. The repository does not currently provide a two-institute Student Portal integration fixture or test runner. Static source review cannot establish runtime cross-tenant behavior; see the regression report for required follow-up.
