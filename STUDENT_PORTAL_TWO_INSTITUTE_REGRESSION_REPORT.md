# Student Portal Two-Institute Regression Report

Date: 2026-12-06

## Required scenario

The requested scenario requires two separate institutes with independent Student, User, Admission, Attendance, Payment, HallTicket, Exam, ExamResult, Support, Leave, and Certificate records. Each operation must be exercised once with same-institute data and once with another institute's IDs, including start/submit and PDF paths.

## Results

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

## Overall status

**PARTIAL.** Static source checks show scoped query patterns in the reviewed portal controllers and the changes are syntax-valid. The security requirement is not verified until the same/cross-institute route tests are run against isolated Institute A and Institute B fixtures. Do not treat this report as a PASS for complete two-institute isolation.

## Exact next steps

1. Add an isolated integration test setup using the project's chosen MongoDB test convention; do not weaken production middleware.
2. Seed two test institutes and tenant-owned records with separate student accounts; authenticate using requests carrying each institute domain.
3. For each Student Portal route, assert same-institute success and cross-institute 404/403 behavior after substituting path IDs, payload IDs, query IDs, and spoofed institute fields/headers.
4. Specifically test starting and submitting a foreign hall-ticket attempt, results retrieval, support reply/status mutation, leave cancellation/review and attendance side effects, certificate list/PDF, and account linking.
5. Run authentication and exam regression tests, plus the new two-institute suite. Record actual output before changing this report's status to PASS.
6. In a separate approved data-maintenance task, inventory records with null/missing `instituteId` and migrate only records with verified ownership, following the audit report's plan.
