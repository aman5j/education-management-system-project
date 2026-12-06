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

## Final verification addendum (2026-12-06)

The isolated two-institute integration suite found two ownership gaps that were not evident from query inventory alone:

1. Student support replies called the ticket ownership helper without `instituteId`. The call now supplies the trusted institute context.
2. Admin password reset scoped the User by institute but did not verify that the target Student record also belonged to that institute. It now confirms the Student first, before looking up/updating the account.

Both fixes were verified by the passing two-institute HTTP suite; the prior correct same-institute support reply and password-reset paths also pass.

The read-only audit script was run against local MongoDB database `education_management` at `127.0.0.1`. It changed zero records. Results: `users` 2/2 with 0 missing; `students` 2/2 with 0 missing; `studentadmissions` 2/2 with 0 missing; `payments` 2/2 with 0 missing; `courses` 3/3 with 0 missing; `batches` 3/3 with 0 missing; `subjects` 0/0; `exams` 1/1 with 0 missing; `certificates` 1/1 with 0 missing. `attendance`, `halltickets`, `examresults`, `examaccessrequests`, support collections, leaves, notes, assignments, and related collections were absent from this local database. `institutesettings` was also absent. The exact per-collection output is in the final report.

These counts describe only the selected local `education_management` database. No remote or production URI was read, and these counts cannot be generalized to a deployment database. The existing local `ems_platform` database was not inspected.

The HTTP suite confirmed the Student Portal certificate listing and admin share ownership. The Student PDF handler in `certificatePdf.controller.js` is not mounted by any route; requests to `/api/student-portal/certificates/:id/pdf` return 404 for both same-institute and foreign IDs. The existing UI instead consumes the stored `/uploads/certificates/...` asset URL, also used by public verification. A tenant-private PDF endpoint/public certificate policy decision remains open; this task did not change that workflow.

## Initial verification boundary (superseded by final verification addendum)

At initial audit time, no production database, real institute records, or credentials were used, and no two-institute Student Portal fixture existed. The final verification addendum records the subsequently created isolated fixture and the local read-only count audit.
