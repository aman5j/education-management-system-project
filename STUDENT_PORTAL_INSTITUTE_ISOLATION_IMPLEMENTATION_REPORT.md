# Student Portal Institute Isolation Implementation Report

Date: 2026-12-06

## Implemented changes

| File | Change | Status |
|---|---|---|
| `backend/src/controllers/studentExam.controller.js` | Linked Student lookup now includes trusted `instituteId`; hall tickets require Student ownership and institute ownership together; Course/Exam populations are matched to the institute; result, request, and Subject lookups are scoped; exam fee helper receives `instituteId`; new attempts store `instituteId`. | PASS — syntax checked; runtime tenant tests remain outstanding |
| `backend/src/controllers/studentPortal.controller.js` | Dashboard Course and Exam references are both populated with institute matching. Existing dashboard calculations and response shape remain intact. | PASS — syntax checked |
| `backend/src/controllers/certificateSharing.controller.js` | Student certificate listing requires an institute-owned linked Student; only certificates whose Course reference belongs to that institute are returned. Admin share verifies the certificate's Student and Course references belong to the current institute. | PARTIAL — syntax checked; integration test outstanding |
| `backend/src/controllers/certificatePdf.controller.js` | Student PDF access verifies institute context, linked Student ownership, shared certificate ownership, and tenant-owned Course before opening the file. Existing PDF response and file handling are unchanged. | PARTIAL — syntax checked; integration test outstanding |
| `backend/src/controllers/leaveRequest.controller.js` | Removed a duplicate `instituteId` property in approved-leave attendance creation. Existing attendance operation remains institute-scoped. | PASS — syntax checked |

No model or index was changed. Exam score calculation, answer snapshots, attempt submission, result publication, and question-bank structure/workflows were not changed. Existing API response structures and dashboard calculations were preserved.

## Findings not changed

- Support operations reviewed already scope tickets, messages, counters, aggregations, student matching, and mutations by institute. Routes retain the existing role checks.
- Leave student/admin operations and resulting attendance reads/writes already scope by institute. Authenticated reviewers are loaded by the institute-scoped authentication middleware.
- Account link and create-account operations verify Student and User ownership against the trusted institute. User email is globally unique, and login is by email plus the institute resolved from the domain. The global email index was not changed because replacing it requires a coordinated index/data migration and changes to legacy forgot-password behavior.
- Certificate has no Admission reference. Admission ownership cannot be checked from that model without changing certificate generation/workflow.
- Existing global unique certificate fields and ID-based compound unique constraints were left unchanged. See the audit report for index details and migration implications.

## Initial commands and results (before final verification update)

- `node --check` on modified controllers and related Student Exam Access controller: PASS (no syntax errors).
- `node --test backend/scripts/phase4IndexHelpers.test.js`: PASS, 4 tests passed, 0 failed.
- `npm.cmd exec -- eslint ...` on modified controllers: BLOCKED; ESLint 9.39.4 reports no `eslint.config.js`/`.mjs`/`.cjs` in the backend. The project lint command therefore needs a compatible ESLint flat config or an explicitly configured legacy mode.
- No backend `test` script is defined in `backend/package.json`; the only existing test file found is `backend/scripts/phase4IndexHelpers.test.js`.
- No two-institute runtime test was run; fixture/database infrastructure is absent. This remains an explicit release blocker for claiming full isolation.

## Initial remaining risks (superseded where addressed below)

1. Runtime cross-institute integration coverage for all Student Portal modules is missing.
2. Historical null/missing `instituteId` record counts and ownership cannot be verified without a database audit.
3. Global User email uniqueness prevents duplicate email addresses across institutes and needs product-level migration planning if that behavior should change.
4. Certificate Admission ownership cannot be checked because the model stores no Admission reference.

## Final verification update (2026-12-06)

The new test setup runs against a fresh local database named `ems_student_portal_security_test_*`, seeded with two institutes and tenant-specific accounts/data. It refuses nonlocal MongoDB hosts and database names without the test prefix. Each run retains its unique database for review and cleans only the exact temporary files created by the test. No test records are deleted.

The suite found and fixed two additional issues:

- `backend/src/controllers/support.controller.js`: pass trusted `instituteId` to the student ticket lookup used when replying.
- `backend/src/controllers/studentPortal.controller.js`: verify the requested Student belongs to the trusted institute before resetting a linked login password.

New verification files:

- `backend/test/studentPortalIsolation.integration.test.js`
- `backend/scripts/auditStudentPortalInstituteOwnership.js`
- `backend/package.json` adds `test:student-portal-isolation`.

Latest integration result: **PASS**, 11 tests passed, 0 failed. The tests cover domain/JWT mismatch, spoofed institute and student IDs, dashboards, courses/recommendations, attendance, fees/payments, admissions, profile/photo/documents, exam instructions/access/start/submit/results, support student/admin operations, leave and attendance side effects, certificate list/share, account create/link/password reset, Notes, and Assignment list/detail/attachments/submissions/history. The available existing helper suite also passes 4/4.

The read-only audit script ran against local `education_management` and reported zero missing `instituteId` values in every present, inspected collection. Several expected collections were absent. It did not connect to remote or production. Therefore production/deployment historical counts remain **BLOCKED** until an explicitly approved non-production snapshot or equivalent is provided.

Certificate PDF limitation: the PDF controller is not mounted, and the Student Portal URL pattern returns 404 for both same- and cross-institute IDs. The existing browser flow consumes static `/uploads/certificates/...` URLs used by public verification. A tenant-private PDF endpoint cannot be marked PASS without deciding how it should interact with that public verification and existing direct-URL contract.

Updated completion estimate: **PARTIAL — 90% verified**. Runtime tests pass for mounted Student Portal operations except the unmounted PDF endpoint. The deployment database was not audited, and certificate PDF privacy policy remains unresolved. Do not claim 100% completion.

## Initial completion estimate (superseded by final verification update)

**PARTIAL — 65% of requested work verified.** Targeted source fixes and syntax checks are complete, and the available helper tests pass. The requested two-institute tests, database historical-record inspection, and full authentication/exam regression suites could not be run with the repository's current test and database setup. This estimate is not a claim of complete tenant isolation.
