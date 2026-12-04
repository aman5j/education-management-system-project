# EMS Phase 4F post-audit completion report

Date: 2026-12-04

## Verdict

**PHASE 4F NOT COMPLETE.** The repository does not contain outputs from the six requested latest audit scripts. Earlier saved index/preflight text cannot establish current index access timestamps, query winning indexes, role-reference state, total capacity, platform backup coverage, or two-institute regression. No database-dependent pass is claimed.

## Changes in this review

- Identified that `backend/src/config/platformDb.js` connects using `PLATFORM_MONGO_URI` unchanged. The selected database is determined by the URI path. The exact local correction is to set its database path to `/ems_platform` (preserve existing host and query options); do not change `MONGO_URI`, print the URI, or edit `.env`. After correction, independently run `node scripts/phase4fBackupAudit.js` and require `PLATFORM_DATABASE: FOUND database=ems_platform`. This verification has not been performed because the current setting selects `education_management_system` and live output is unavailable.
- Added `PHASE_4F_BACKUP_VERIFICATION.md` with Database Tools installation requirement, archive/coverage checks, and isolated restore commands. The tar listing failure is consistent with a gzip MongoDB archive stream, not a tar archive. Backup and restore remain unverified.
- Updated `phase4fTwoInstituteReadinessAudit.js` to inspect the Option A shared tenant database and scope users/roles by `instituteId`; `Institute.databaseName` is legacy metadata, not a database selector.
- Added `backend/scripts/phase4fFinalCompletion.js`. It dispatches the existing stages, records subprocess timestamps/exit codes/sanitized outputs to a unique JSON report, and refuses to claim completion when mandatory evidence is missing. Its BACKUP stage inventories existing backups only; backup creation, restore and actual regression remain separately gated manual work and are not automated by this script.
- Added `PHASE_4F_TWO_INSTITUTE_REGRESSION_PLAN.md` and updated `PHASE_4F_INDEX_DECISION_AUDIT.md`. Candidate decisions remain BLOCKED pending the required live stats, timestamps, data, query shapes and explain evidence. No drop command or deletion automation was prepared.

No `.env` was read into output or edited. No MongoDB credentials were printed. No database, index or document was changed; no restore, production test-data setup, commit, push, merge or reset was performed. Exam Result and Subject Question Bank workflows were not changed.

## Local verification

Run from `backend`:

```powershell
node --check scripts/phase4fTwoInstituteReadinessAudit.js
node --check scripts/phase4fBackupAudit.js
node --check scripts/phase4fDatabaseCapacityAudit.js
node --check scripts/phase4fCompleteIndexDecisionAudit.js
node --check scripts/phase4fRoleReferenceAuditFinal.js
node --check scripts/phase4fFinalVerification.js
node scripts/phase4fFinalVerification.js
node --check scripts/phase4fFinalCompletion.js
node scripts/phase4fFinalCompletion.js --help
```

Expected local checks: syntax passes; helper tests, institute model verification and schema/index source audit pass. Database-related checks are expressly not part of this local script. The Phase 4F final-verification script checks presence of all four Phase 4F reports.

The orchestrator was checked with `node --check`, `--help`, and a `--stage REGRESSION` dry run. The latter correctly recorded BLOCKED and generated `docs/phase4f-reports/phase4f-final-completion-<timestamp>.json`; it did not connect to MongoDB or write test data. A partial stage run always leaves the overall verdict incomplete.

## Exact remaining manual actions

1. Correct local `PLATFORM_MONGO_URI` database path to `ems_platform`, preserving options. Do not share its value. Independently confirm it via `phase4fBackupAudit.js` and verify the active tenant database via its printed database-name field only.
2. Install MongoDB Database Tools (`mongodump`, `mongorestore`), set `PHASE4F_BACKUP_ARCHIVE` and `PHASE4F_TENANT_DATABASE`, then follow `PHASE_4F_BACKUP_VERIFICATION.md`. Require archive integrity and explicit namespaces for both tenant and platform. Restore only into confirmed nonexistent disposable database names on an isolated test deployment.
3. Capture complete outputs from all six named scripts after connection/database selection is confirmed. `phase4fCompleteIndexDecisionAudit.js` must show specs/options, `$indexStats` ops and since, data ownership, and executionStats plans/winning indexes for each candidate. Zero usage alone is not a removal criterion. Keep credentials and raw URIs out of shared logs.
4. Verify at least two active/ready platform institutes and corresponding active admin users and roles scoped to each institute in the one shared tenant DB. Provision two test institutes/admins/roles and fixtures only in a separately verified disposable shared test DB (`PHASE4F_TEST_MONGO_URI`), then exercise allowed same-key coexistence and denied cross-institute reads/updates.
5. Update each decision from evidence. No index drop is authorized by this report; do not drop indexes or delete documents during this task.

Expected blockers until these actions pass: platform URI points to the tenant DB; database tools/archive coverage unavailable; latest requested audit output absent; no current live index stats/plans/role refs/capacity; no verified two-institute disposable regression environment.
