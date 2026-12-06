# Student Portal Final Security Verification

Date: 2026-12-06  
Repository HEAD at start: `abedb93b2cb70c85804001260c372bdda455e320` (`main`). Working tree was clean at start. No commit or push was made.

## Status summary

| Area | Status | Result |
|---|---|---|
| Two-institute HTTP security suite | PASS | 11 tests passed, 0 failed on the final run using a dedicated local test database. |
| Available existing index helper tests | PASS | 4 passed, 0 failed. |
| Local historical `instituteId` audit | PASS, local scope only | Read-only against local `education_management`; zero missing values in present collections; zero writes. |
| Production/deployment historical audit | BLOCKED | No production data/URI was accessed. The local count cannot represent deployment state. |
| Certificate list and share ownership | PASS | Same-institute list/share succeed; foreign certificate does not appear and foreign share is denied. |
| Student certificate PDF API | BLOCKED | Expected API route is not registered; the Student path returns 404 for same and foreign IDs. Existing UI uses static URLs also used by public verification. |
| `User.email` strategy | PASS, unchanged | Email remains globally unique; login resolves email with trusted institute context. No index/auth migration was attempted. |
| Overall | PARTIAL | Do not claim 100%; the PDF privacy contract and deployment database counts remain unresolved. |

## Tests executed

1. From `backend/`: `npm.cmd run test:student-portal-isolation`  
   **Final output:** 11 tests, 11 passed, 0 failed. This used a fresh local database named with the `ems_student_portal_security_test_*` prefix. It refused nonlocal Mongo hosts and database names outside that prefix. Test fixtures were retained for inspection; no test database was dropped.

2. `node --test scripts/phase4IndexHelpers.test.js`  
   **PASS:** 4 passed, 0 failed.

3. `node --check` for the modified controllers, integration test, and audit script  
   **PASS:** no syntax errors.

4. `git diff --check`  
   **PASS:** no whitespace errors.

5. ESLint targeted run  
   **BLOCKED:** ESLint 9.39.4 cannot find an `eslint.config.js`, `.mjs`, or `.cjs` file in the backend. No ESLint configuration was introduced as part of this security task.

Initial harness runs failed before final completion because of an invalid generated institute hostname/slug and a test helper passing the already-hashed password back to login. Later failing assertions exposed the two controller issues listed below. The final integration run passed after correcting fixture code and those verified security gaps.

## Two-institute results

The suite created two Institute records in a single shared test database, with separate Admin and Student accounts plus separate Student, Course, Batch, Admission, Attendance, Payment, Subject, Exam, HallTicket, ExamAccessRequest, Support, Leave, Note, Assignment, and Certificate records.

**Same-institute operations passed:** dashboard; courses and recommendations; attendance; fees/payments; admission details; profile and profile photo; documents and downloads; exam list, instructions, access requests, start, submit and results; support ticket creation/list/details/replies/admin operations; leave creation/cancellation/approval and attendance side effect; certificate listing and share; student account creation/linking/password reset; Notes; Assignment list/details/attachments/submission/history.

**Cross-institute attacks were rejected or isolated:** URL ID substitutions for records with ID-addressed routes; foreign Student/admission/exam/result/support/leave/certificate/note/assignment IDs; cross-institute account linking/creation/password reset; a User linked to another institute's Student; mismatched domain/JWT; missing/invalid domain; and spoofed body/query `instituteId` and `studentRecord`. Student access to Admin account routes was denied.

Exam attempts succeeded for both institutes. The test submitted the correct seeded answer and observed 10 obtained marks out of 10 and 100 percent. This verifies the existing exam evaluation path ran successfully; no score formula or result workflow was changed.

## Newly discovered and fixed issues

- `backend/src/controllers/support.controller.js`: student reply lookup omitted the institute argument. The trusted `req.institute.instituteId` is now passed to the ownership helper. Same-institute replies and cross-institute denial passed the integration suite.
- `backend/src/controllers/studentPortal.controller.js`: password reset scoped the User but did not validate that the target Student also belonged to the institute. A B-institute User with a mismatched A-institute `studentRecord` demonstrated the gap. The route now verifies the Student under the trusted institute before changing credentials. Same-institute reset and foreign Student rejection passed.

## Read-only historical database audit

Executed:

```powershell
$env:EMS_STUDENT_PORTAL_AUDIT_URI='mongodb://127.0.0.1:27017/education_management'
node scripts/auditStudentPortalInstituteOwnership.js
```

Result: `auditMode: read-only`, `recordsChanged: 0`.

| Collection | Total | Missing/null `instituteId` | Verified mapping needed |
|---|---:|---:|---:|
| users | 2 | 0 | 0 |
| institutesettings | 0 | 0 | 0 |
| students | 2 | 0 | 0 |
| studentadmissions | 2 | 0 | 0 |
| attendance | 0 | 0 | 0 |
| payments | 2 | 0 | 0 |
| courses | 3 | 0 | 0 |
| batches | 3 | 0 | 0 |
| subjects | 0 | 0 | 0 |
| exams | 1 | 0 | 0 |
| halltickets | 0 | 0 | 0 |
| examresults | 0 | 0 | 0 |
| examaccessrequests | 0 | 0 | 0 |
| supporttickets | 0 | 0 | 0 |
| supportmessages | 0 | 0 | 0 |
| supportcounters | 0 | 0 | 0 |
| leaverequests | 0 | 0 | 0 |
| certificates | 1 | 0 | 0 |
| notes | 0 | 0 | 0 |
| assignments | 0 | 0 | 0 |
| assignmentsubmissions | 0 | 0 | 0 |
| assignmentsubmissionversions | 0 | 0 | 0 |
| assignmentevaluations | 0 | 0 | 0 |
| notifications | 0 | 0 | 0 |
| alertnotices | 0 | 0 | 0 |
| alertnoticedismissals | 0 | 0 | 0 |

For these zero-count rows the collection was absent; the read-only script reports `collectionPresent: false` and counts total/missing as zero.

This is only the local database `education_management`; it is not claimed to be the deployment database. No remote or production connection was used. The local `ems_platform` database was not inspected. The script refuses unmarked remote database names and performs count operations only.

## Authentication and email uniqueness

The test suite authenticated both institute Students and Admins through `/api/auth/login`, confirmed a B-domain request with an A token is rejected, checked an account created for B cannot log in at A, and exercised Admin password reset. Login still selects by email and trusted `instituteId`. The `User.email` global unique index and legacy forgot-password lookup remain unchanged. Same email across institutes therefore remains unsupported until a separate compatible migration/product decision is made.

## Exam and certificate regression

- Exam start and submit passed for both tenants; the submitted correct answer produced 10/10 and 100%. Existing ExamResult workflow and scoring source were not changed.
- Subject Question Bank schema and workflows were not changed.
- Certificate list and share checks passed.
- The repository contains `getStudentCertificatePdf`, but no route mounts it. The integration suite confirmed `/api/student-portal/certificates/:id/pdf` is 404 for both a same-institute and foreign ID. Existing Student UI consumes `/uploads/certificates/...`, which is also used by public verification. Tenant-private viewing cannot be verified without a decision on that existing public direct-URL behavior. No route or URL contract was changed.

## Exact modified files

- `backend/package.json`
- `backend/src/controllers/support.controller.js`
- `backend/src/controllers/studentPortal.controller.js`
- `backend/scripts/auditStudentPortalInstituteOwnership.js`
- `backend/test/studentPortalIsolation.integration.test.js`
- `STUDENT_PORTAL_INSTITUTE_ISOLATION_AUDIT.md`
- `STUDENT_PORTAL_INSTITUTE_ISOLATION_IMPLEMENTATION_REPORT.md`
- `STUDENT_PORTAL_TWO_INSTITUTE_REGRESSION_REPORT.md`
- `STUDENT_PORTAL_FINAL_SECURITY_VERIFICATION.md`

## Test database retention

The final passing run used `ems_student_portal_security_test_1796532126088_9058d7`. Eight test databases are retained on the local MongoDB server from the initial harness attempts and final runs: `ems_student_portal_security_test_1796531052028_508146`, `ems_student_portal_security_test_1796531084195_cdcba7`, `ems_student_portal_security_test_1796531204462_03c55f`, `ems_student_portal_security_test_1796531241342_245f41`, `ems_student_portal_security_test_1796531321834_7a857f`, `ems_student_portal_security_test_1796531462229_89bdcc`, `ems_student_portal_security_test_1796531633186_6e3323`, and `ems_student_portal_security_test_1796532126088_9058d7`. Earlier databases include failed setup/assertion runs; none were dropped. Temporary files created by the harness were removed by exact path, while test records/databases were retained.

## Remaining blockers and next steps

1. Decide whether Student certificate PDF viewing must be tenant-private or remain publicly verifiable by its existing static URL. If private access is required, plan a compatible route/storage/UI change and explicitly preserve the public verification flow.
2. Run the read-only audit script against an approved non-production snapshot of the actual deployment database. Do not point it at production. The local audit does not certify remote data.
3. Add an ESLint 9 flat config in a separate tooling task if lint verification is required.
4. Retain the generated test databases until reviewed; the test harness intentionally does not drop them.

**Final completion: PARTIAL — 90% verified.** The mounted portal boundaries covered by the integration suite pass. The PDF privacy behavior and deployment database audit remain unresolved, so 100% completion is not claimed.
