# Student Portal Two-Institute Regression Report

Date: 2026-12-06

## Required scenario

The requested scenario requires two separate institutes with independent Student, User, Admission, Attendance, Payment, HallTicket, Exam, ExamResult, Support, Leave, and Certificate records. Each operation must be exercised once with same-institute data and once with another institute's IDs, including start/submit and PDF paths.

## Initial results (before final integration suite)

| Requirement | Result | Evidence |
|---|---|---|
| Institute A and B own-dashboard success | BLOCKED | No isolated two-institute DB fixture/test framework is present. |
| Cross-institute student/admission/attendance/fees/payment denial | BLOCKED | No runtime integration fixture. Controller query audit shows institute-scoped reads in the reviewed paths. |
| Cross-institute ticket/exam/attempt/result denial | PARTIAL | Query filters/population scopes and attempt creation were corrected; runtime requests and database assertions were not run. |
| Cross-institute support/leave/certificate/PDF denial | PARTIAL | Scoped controller paths were reviewed; Student/Course verification added to certificate list, share, and Student PDF; runtime requests were not run. |
| Cross-institute account linking denial | PARTIAL | Both account and Student are selected within the trusted institute; runtime route test was not run. |
| URL ID substitution for update/delete | PARTIAL | Support, leave, certificate, and exam mutation lookups reviewed use institute and/or authenticated student ownership; no runtime mutation tests. |
| Missing/invalid institute context rejected | PARTIAL | Global resolver precedes institute routes; authentication checks trusted context/JWT match. Runtime middleware tests were not run. |
| Frontend `instituteId` override rejected/ignored | PARTIAL | Student Portal services send no `instituteId`; backend uses `req.institute`. Runtime spoof-header/body/query test was not run. |
| Same-institute operations and existing behavior | PARTIAL | Existing helper tests pass; no Student Portal integration suite exists. |

## Commands actually executed

- `node --check` for modified Student Exam, Student Portal, Leave, Certificate Sharing, Certificate PDF controllers, plus Student Exam Access: PASS (all returned without syntax errors).
- `node --test backend/scripts/phase4IndexHelpers.test.js`: PASS — 4 passed, 0 failed.
- ESLint targeted run: BLOCKED — ESLint 9.39.4 could not find a flat config.
- No Student Portal test script exists in `backend/package.json`. No test database or two-institute fixtures were provisioned, so no cross-tenant HTTP tests were executed.

## Initial overall status (superseded by final execution update)

**PARTIAL.** Static source checks show scoped query patterns in the reviewed portal controllers and the changes are syntax-valid. The security requirement is not verified until the same/cross-institute route tests are run against isolated Institute A and Institute B fixtures. Do not treat this report as a PASS for complete two-institute isolation.

## Initial next steps (completed or superseded by final execution update)

1. Add an isolated integration test setup using the project's chosen MongoDB test convention; do not weaken production middleware.
2. Seed two test institutes and tenant-owned records with separate student accounts; authenticate using requests carrying each institute domain.
3. For each Student Portal route, assert same-institute success and cross-institute 404/403 behavior after substituting path IDs, payload IDs, query IDs, and spoofed institute fields/headers.
4. Specifically test starting and submitting a foreign hall-ticket attempt, results retrieval, support reply/status mutation, leave cancellation/review and attendance side effects, certificate list/PDF, and account linking.
5. Run authentication and exam regression tests, plus the new two-institute suite. Record actual output before changing this report's status to PASS.
6. In a separate approved data-maintenance task, inventory records with null/missing `instituteId` and migrate only records with verified ownership, following the audit report's plan.

## Final execution update (2026-12-06)

### Executed integration suite

Command: `npm.cmd run test:student-portal-isolation` from `backend/`
Result on the final run: **PASS** — 11 tests, 11 passed, 0 failed. The suite used one fresh local test database with two institutes in the same database, distinct Admin/Student accounts, and separate tenant-owned records. It did not use deployment credentials or production data.

Scenarios passing:

- Own dashboard, course list, recommendations, attendance, fees/payments, admissions, profile, profile photo, documents, exam list/instructions/access request/start/submit/results, support tickets/replies/admin operations, leave creation/cancellation/approval/attendance effect, certificate listing/share, account create/link/password reset, Notes, Assignment details/attachments/submission/history.
- Foreign institute IDs in URL paths were rejected for applicable endpoints. Body/query `instituteId` and `studentRecord` spoofing did not switch tenant context.
- Cross-domain JWT, invalid domain, missing institute context, a user with a foreign linked `studentRecord`, and student access to admin account endpoints were rejected.
- Exam attempts on both institutes submitted successfully; the seeded correct answer produced 10/10 marks and 100%, with result retrieval scoped to the owning student.
- Cross-institute admin password reset targeting a foreign Student was rejected after an added Student ownership check.
- Student support reply was exercised after adding the missing institute scope argument.

### Historical ownership counts

Command: `$env:EMS_STUDENT_PORTAL_AUDIT_URI='mongodb://127.0.0.1:27017/education_management'; node scripts/auditStudentPortalInstituteOwnership.js` from `backend/`
Result: **PASS, read-only**, `recordsChanged: 0`. This is a local database audit only; it is not a production/deployment database audit.

| Collection | Total | Missing/null `instituteId` | Requires verified mapping |
|---|---:|---:|---:|
| users | 2 | 0 | 0 |
| institutesettings | 0 (absent) | 0 | 0 |
| students | 2 | 0 | 0 |
| studentadmissions | 2 | 0 | 0 |
| attendance | 0 (absent) | 0 | 0 |
| payments | 2 | 0 | 0 |
| courses | 3 | 0 | 0 |
| batches | 3 | 0 | 0 |
| subjects | 0 | 0 | 0 |
| exams | 1 | 0 | 0 |
| halltickets | 0 (absent) | 0 | 0 |
| examresults | 0 (absent) | 0 | 0 |
| examaccessrequests | 0 (absent) | 0 | 0 |
| supporttickets | 0 (absent) | 0 | 0 |
| supportmessages | 0 (absent) | 0 | 0 |
| supportcounters | 0 (absent) | 0 | 0 |
| leaverequests | 0 (absent) | 0 | 0 |
| certificates | 1 | 0 | 0 |
| notes | 0 (absent) | 0 | 0 |
| assignments | 0 (absent) | 0 | 0 |
| assignmentsubmissions | 0 (absent) | 0 | 0 |
| assignmentsubmissionversions | 0 (absent) | 0 | 0 |
| assignmentevaluations | 0 (absent) | 0 | 0 |
| notifications | 0 (absent) | 0 | 0 |
| alertnotices | 0 (absent) | 0 | 0 |
| alertnoticedismissals | 0 (absent) | 0 | 0 |

Remote databases without an explicit non-production marker are refused by the audit script. The local `ems_platform` database was not inspected.

### Remaining BLOCKED item

`GET /api/student-portal/certificates/:id/pdf` returned 404 for both same- and foreign-institute IDs because the existing `certificatePdf.controller.js` handler is not registered on any route. The UI currently opens stored `/uploads/certificates/...` URLs, also returned by public certificate verification. Same-institute PDF viewing through the requested private handler and cross-institute denial cannot both be marked PASS until the desired privacy behavior is decided and the existing public verification flow is addressed. No route or certificate URL behavior was changed here.

The run creates unique `ems_student_portal_security_test_*` databases and retains them; test records were not dropped. The local historical audit database was queried only with count operations.
