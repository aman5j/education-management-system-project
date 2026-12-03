# EMS Phase 4F Final Completion Report

Date: 2026-12-03

## Final verdict

**PHASE 4F NOT COMPLETE — BLOCKED**

Database-dependent audits and regression checks could not be completed. The credential visible in the IDE context has not been rotated, as confirmed by the user. The user explicitly authorized read-only use of the existing local configuration; one sanitized connection attempt was made and failed before server selection with `ETIMEOUT`. No database connection succeeded, and no database queries or writes were performed.

## Repository state

- Latest remote GitHub `main` at the start of this toolkit work: `42a045a5e9258ff096869788488548ea980a86e3` (confirmed using the connected GitHub read-only endpoint).
- Local `HEAD` at the start of this toolkit work: `2d9928e8c4315ee62baf2ccf48b860f084f3b2f5`; local and remote do not match.
- Branch: `main`.
- Working tree at start of this continuation: clean.
- Current changes: DNS initialization order was corrected in four read-only Phase 4F database scripts and the standalone connection diagnostic; the diagnostic now logs only error category/code. This report is also being updated. The `StudentAdmission` cleanup is already present in `HEAD`.
- No commit, push, merge, reset, or checkout was performed in this continuation.
- Exam Result and Subject Question Bank files were not changed.

## Changes made

The current `HEAD` contains the previously reviewed removal of three redundant single-field `schema.index()` declarations from `StudentAdmission` for `student_id`, `course_id`, and `batch_id`. Each field retains `index: true`; the compound `{ admission_date: -1, status: 1 }` index and other schema index declarations remain. Model verification after that cleanup passed 50/50 without duplicate-index warnings. No database index was changed.

In this continuation, the four database audit/check scripts and `scripts/testMongoConnection.js` were updated to call `dns.setServers(["1.1.1.1", "8.8.8.8"])` before dynamically importing Mongoose. The connection diagnostic now reports only error name/code/codeName, avoiding raw connection error text. No application startup, production DNS configuration, or `.env` file was changed.

## Atlas and DNS preflight

The user confirmed the exposed MongoDB credential has not yet been rotated; this remains a security risk. The latest instruction explicitly authorized read-only use of the existing configuration. One sanitized connection attempt was made after configuring DNS before the dynamic Mongoose import. It failed with `ETIMEOUT` before connecting, so no authenticated database access occurred.

Read-only DNS diagnostics found:

- Node.js: `v24.13.0`; Mongoose: `8.24.4`; MongoDB Node driver: `6.20.0`.
- PowerShell resolved three SRV targets and one TXT record for the Atlas host. Each SRV target resolved to A and AAAA results.
- `ipconfig /all` reported OS DNS server `10.130.225.74`. `Get-DnsClientServerAddress` was denied by the sandbox.
- Node's default c-ares DNS server list was `127.0.0.1`; Node SRV and TXT lookups returned `ECONNREFUSED`.
- The standalone audit and connection-check scripts override DNS to `1.1.1.1` and `8.8.8.8`; Node lookups through those resolvers timed out. A repeated isolated diagnostic using the exact `dns.setServers(["1.1.1.1", "8.8.8.8"])` configuration also timed out for both SRV and TXT. The user reports that the same DNS setting succeeded outside this Codex runtime; that result was not reproducible here.
- After moving DNS setup ahead of dynamic Mongoose imports, `node scripts/testMongoDNS.js` still failed with `ETIMEOUT` on `_mongodb._tcp.cluster0.5wpximp.mongodb.net`.
- A diagnostic attempt directly using the OS DNS server from Node timed out. Node `dns.lookup()` returned `ENOTFOUND`.
- PowerShell TCP probes to all three SRV targets on port 27017 returned `False`.
- No HTTP(S)/ALL proxy environment variables or WinHTTP proxy were detected. Firewall-profile and VPN-adapter status were unavailable through this sandbox.

This explains the resolver discrepancy: PowerShell resolved through its Windows resolver path, while Node's resolver used a loopback DNS stub; Node queries sent directly to public DNS timed out in this runtime. The runtime also could not reach Atlas on port 27017. The sanitized MongoDB connection attempt failed with `{ name: 'Error', code: 'ETIMEOUT', codeName: null }`; authentication and database selection were not reached. Atlas cluster health and Atlas network-access-list configuration were not independently verified. The exposed credential remains unrotated and is a security risk. The next step is to rotate it, then run the database audits from an environment where Node can resolve Atlas SRV/TXT records and reach the Atlas hosts on port 27017. Do not change Windows DNS, weaken TLS/firewall settings, or replace the SRV URI with guessed hosts.

The Node scripts were launched from the PowerShell shell available in this Codex environment. This establishes that this sandboxed PowerShell-to-Node path fails; it does not establish whether a separate user desktop PowerShell session can connect.

## Backup and capacity

- The previously reported archive `C:\Users\hp\EMS-Backups\education_management_system-20261203-142813.archive.gz` exists and was readable; previously measured size was 7,815,822 bytes.
- The prior report stated a `mongorestore --dryRun` had zero failures, but this could not be independently repeated: `mongorestore` and `mongodump` are unavailable in this environment.
- Separate `ems_platform` backup coverage is unknown. A platform connection configuration exists in source, but database existence could not be checked without connecting.
- The prior collection count was approximately 499. Current collection count and remaining capacity are unknown.
- No database, collection, or test data was created, deleted, or restored.

## Phase status

| Stage | Status | Evidence / blocker |
|---|---|---|
| 4F.1 Migration safety fixes | PASSED previously; no new migration action | Existing index helper and creation script were inspected. `--check` is read-only; `--apply` creates indexes and is not a cleanup operation. |
| 4F.2 Backup checkpoint | BLOCKED / partial | Archive exists and is readable; restore dry-run and platform backup coverage could not be verified here. |
| 4F.3 Legacy index evidence | BLOCKED | Connection diagnostic failed with `ETIMEOUT`; no live evidence query ran. |
| 4F.4 Role reference audit | BLOCKED / partial | Legacy `seedUsers.js` remains intentionally disabled. Database references and ownership could not be queried. |
| 4F.5.1 Migration planner | BLOCKED | Connection diagnostic failed with `ETIMEOUT`; no live index/data/usage evidence. |
| 4F.5.2 Schema/index source audit | PASSED | 52 model files scanned; 50 relevant index declaration blocks. |
| 4F.5.3 Final index decisions | BLOCKED | Exact live index specs, data compatibility, usage periods, and query plans are unavailable. No deletion recommendation is made from source alone. |
| 4F.5.4 Controlled cleanup | NOT STARTED — REQUIRES APPROVAL | No exact targets are approved. No cleanup script was created with guessed live definitions. No index removal occurred. |
| 4F.6 Two-institute regression | BLOCKED | No safe test database or two ready institutes could be verified; no writes were attempted. |
| 4F.7 Final verification | PARTIAL | Local tests and source checks passed; database inventory and tenant regression remain blocked. |

## Source-level index decision inventory

The replacement definitions below are what current Mongoose source declares. Actual database definitions and their options remain unknown, so all candidates are **BLOCKED / INVESTIGATE** pending a successful read-only inventory.

| Candidate collection/index | Source replacement or dependency | Decision |
|---|---|---|
| `students.rollNo_1` | `institute_rollNo_unique`: `{ instituteId: 1, rollNo: 1 }`, unique. `rollNo` has `sparse: true`, but no explicit field-level `index: true`. | INVESTIGATE; live options, data, usage unavailable. |
| `students.email_1`, `students.unique_nonempty_student_email` | `institute_email_unique`: `{ instituteId: 1, email: 1 }`, unique. | INVESTIGATE; live options, data, usage unavailable. |
| `payments.receipt_no_1` | `institute_receipt_unique`: `{ instituteId: 1, receipt_no: 1 }`, unique. No field-level index declaration on `receipt_no`. | INVESTIGATE; live options, data, usage unavailable. |
| `roles.name_1` | `institute_role_name_unique`: `{ instituteId: 1, name: 1 }`, unique, partial filter `{ instituteId: { $type: "objectId" } }` to preserve global/system roles. | INVESTIGATE; role references and live options unavailable. |
| `supportcounters.name_1` | `institute_support_counter_unique`: `{ instituteId: 1, name: 1 }`, unique. | INVESTIGATE; live options, data, usage unavailable. |
| `supporttickets.ticketNumber_1` | `institute_ticket_number_unique`: `{ instituteId: 1, ticketNumber: 1 }`, unique. `SupportTicket.ticketNumber` still has `index: true`, so Mongoose can declare a standalone index. Admin search filters by institute and ticket-number regex, among other branches, and sorts by `lastMessageAt` then `createdAt`. | INVESTIGATE; no live query plan or usage evidence. Do not remove the source declaration without measuring impact and recreation behavior. |
| `key_1` on website settings collections | Parent-level unique `{ instituteId: 1, key: 1 }` indexes are declared. Collections: `websitebannersettings`, `websitecareersettings`, `websitecategoryhighlightsettings`, `websitecertificatesectionsettings`, `websitecontactsettings`, `websitecoursecategorysettings`, `websitefootersettings`, `websitefreevideosettings`, `websiteheadersettings`, `websitemenusettings`, `websitepartnersettings`, `websiteplacementsettings`, `websitestudyresourcesettings`, `websiteteamsettings`, `websitetestimonialsettings`, `websitetrendingcoursesettings`. | INVESTIGATE; live definitions, data, usage, and query plans unavailable. |
| Nested Website Editor candidates: `slides`, `jobs`, `items`, `listItems`, `columnOneLinks`, `videos`, `quickLinks`, `items`, `logos`, `stories`, `items`, `members`, `testimonials` | Source schemas contain nested keys; inspected nested menu elements do not declare `instituteId`. Actual multikey definitions and nested data must be inspected before any recommendation. | INVESTIGATE; no database assumption made. |

Exact index names alone are insufficient to authorize removal. No database candidate has been classified `SAFE TO REMOVE`.

## Phase 4F final execution toolkit update

The local working tree was clean before this update. GitHub `main` was checked through the connected read-only GitHub endpoint and is at `42a045a5e9258ff096869788488548ea980a86e3`; local `main` is at `2d9928e8c4315ee62baf2ccf48b860f084f3b2f5`. The remote `main` commit is the second parent of local `HEAD`; local `main` includes it and is two local commits ahead per branch tracking. No synchronization or history-changing Git operation was performed. The user's unrotated credential remains a prerequisite blocker for authenticated execution.

Created seven standalone read-only scripts under `backend/scripts/`: preflight, backup audit, database capacity audit, complete index decision audit, final role-reference audit, two-institute readiness audit, and local final verification. Each standalone script that connects to MongoDB sets DNS before dynamic Mongoose import. Created the manual execution guide, index cleanup approval record, and remaining-work report. No MongoDB command was run during toolkit preparation; no indexes/documents were changed, no restore was performed, and no test institute/data was created.

The earlier saved preflight/index output and backup statements in this report are historical evidence only. The new scripts have not been run by the user yet. Therefore DNS/TCP/authentication, current collection capacity, platform database contents/backup coverage, index usage periods, fresh explain plans, role references, and two-institute readiness remain NOT VERIFIED. Verdict remains **PHASE 4F NOT COMPLETE — BLOCKED**.

First command for manual execution, after credential rotation and environment configuration:

```powershell
cd "D:\Education Management System Project Details\project\education-management-system\backend"
```

## Historical local commands and results (earlier checkpoint)

| Command/check | Result |
|---|---|
| Read-only GitHub lookup for `commits/main`; local `git status`, branch, and `rev-parse HEAD` | Remote/local SHA `d2cb37c70d1618798e2f0244c57a9e5306b595d9` match; branch `main`; clean at start of this continuation. |
| `node --test scripts/phase4IndexHelpers.test.js` | 4 passed, 0 failed. |
| `node scripts/verifyInstituteIdModels.js` | 50 checked, 0 failed. After the duplicate declaration cleanup, the duplicate-index warnings no longer appeared. |
| `node scripts/phase4fSchemaIndexSourceAudit.js` | Passed; 52 model files, 50 relevant index declaration blocks. |
| `node --check` on 15 relevant scripts/models/controllers/middleware files | Passed, 15/15. |
| `node --check` on the five scripts changed in this continuation | Passed, 5/5. |
| `npm.cmd ls mongoose mongodb --all` | Mongoose 8.24.4; MongoDB driver 6.20.0. |
| `node scripts/testMongoDNS.js` | Failed after resolver setup with `ETIMEOUT querySrv ETIMEOUT _mongodb._tcp.cluster0.5wpximp.mongodb.net`. |
| `node scripts/testMongoConnection.js` | Failed with sanitized category `{ name: 'Error', code: 'ETIMEOUT', codeName: null }`; no connection was established. |
| `node scripts/phase4fLegacyIndexEvidence.js`, `phase4fLegacyIndexMigrationPlan.js`, `phase4fRoleReferenceAudit.js`, `phase4InstituteUniqueIndexes.js --check` | Not run after the failed connection diagnostic; the scripts require a working database connection. No apply mode was run. Earlier attempts before this continuation also failed with SRV timeout. |
| PowerShell SRV/TXT/A/AAAA resolution and TCP port probes | DNS resolved; port 27017 probes returned false for all three targets. |
| `Get-DnsClientServerAddress`; firewall/VPN checks | DNS-server cmdlet denied; firewall/VPN status unavailable in sandbox. |
| Isolated Node.js DNS test using `dns.setServers(["1.1.1.1", "8.8.8.8"])` | SRV and TXT lookups timed out in this Codex runtime. |

No dedicated two-institute or API integration test was executed. No test is reported as passed unless it ran successfully.

## Remaining blockers and next actions

1. Rotate the exposed MongoDB credential and update the ignored local environment configuration. Do not share the replacement credential.
2. Run Node/Mongoose from an environment where SRV/TXT DNS resolution and outbound TCP 27017 to Atlas work. Confirm cluster availability and Atlas network access there.
3. Verify tenant and platform database backup coverage with available MongoDB Database Tools; record the current collection count and capacity before considering test provisioning.
4. Run the read-only evidence, planner, role-reference, and index-check scripts. Complete the exact candidate decision table, including `$indexStats`, data preconditions, and support query plans.
5. Request explicit approval only after presenting exact index collection/name/specification targets and cleanup commands. No cleanup is authorized by this report.
6. Run two-institute regression only against a verified isolated test database with sufficient capacity and two ready institutes.

No Phase 5 work was started.
