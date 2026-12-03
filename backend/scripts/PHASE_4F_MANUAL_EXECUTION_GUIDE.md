# Phase 4F Manual Execution Guide

Run commands in normal Windows PowerShell from the EMS repository. These audits are read-only. They do not create indexes, update documents, provision institutes, or restore databases.

## Before connecting

The MongoDB credential was previously exposed and the user confirmed it had not been rotated. Rotate it through the approved Atlas process before using any database audit script. Update the local environment configuration yourself; do not share credentials or `.env` contents. These scripts never print the configured URI, but sanitized output should still be reviewed before sharing.

Required environment variable names (values must remain private):

- `MONGO_URI` — tenant database connection.
- `PLATFORM_MONGO_URI` — separate `ems_platform` connection, when platform audits are run.
- `PHASE4F_TENANT_DATABASE` — expected tenant database name for backup audit validation.
- `PHASE4F_BACKUP_ARCHIVE` — path to the archive to inspect.
- `PHASE4F_TEST_MONGO_URI` — a connection to a distinct isolated test database before any two-institute regression writes.

The standalone MongoDB scripts set Node's DNS servers to `1.1.1.1` and `8.8.8.8` before dynamically importing Mongoose. This affects the Node process only; it does not change Windows DNS. A successful DNS or TCP probe does not establish MongoDB authentication. TLS remains enabled by the driver.

## Run sequence

```powershell
cd "D:\Education Management System Project Details\project\education-management-system\backend"

node --check scripts/phase4fPreflight.js
node scripts/phase4fPreflight.js

node --check scripts/phase4fBackupAudit.js
node scripts/phase4fBackupAudit.js

node --check scripts/phase4fDatabaseCapacityAudit.js
node scripts/phase4fDatabaseCapacityAudit.js

node --check scripts/phase4fCompleteIndexDecisionAudit.js
node scripts/phase4fCompleteIndexDecisionAudit.js

node --check scripts/phase4fRoleReferenceAuditFinal.js
node scripts/phase4fRoleReferenceAuditFinal.js

node --check scripts/phase4fTwoInstituteReadinessAudit.js
node scripts/phase4fTwoInstituteReadinessAudit.js

node --check scripts/phase4fFinalVerification.js
node scripts/phase4fFinalVerification.js
```

If one independent audit fails, save its sanitized failure and continue with other read-only audits. Do not retry rapidly; check DNS/firewall/Atlas access first. Never use `phase4InstituteUniqueIndexes.js --apply` as part of this sequence.

## Expected indicators

- Preflight reports DNS SRV/TXT results, per-host TCP status, then distinct MongoDB authentication and database selection statuses.
- Backup audit reports archive existence, byte size, modification time, archive-tool readability and Database Tools availability. Archive listing is not restore verification. A restore dry run is not implemented in this read-only toolkit.
- Capacity audit reports actual database collection/document counts and collection statistics. Atlas cluster capacity must be checked in Atlas because standard database commands do not expose the plan limit.
- Index decision audit prints actual index specifications/options, `$indexStats` counts and `since`, scoped duplicate/ownership summaries, nested-array counts, and read-only `executionStats` explain summaries. An unavailable permission or missing sample is reported as blocked; it is not a pass.
- Role and two-institute audits report counts and readiness metadata, not passwords or user emails.
- Local final verification does not establish database, backup, or tenant regression success.

## Read-only and approval boundaries

All commands above are read-only. There is no restore command or index removal command in this guide. Index cleanup requires review of `PHASE_4F_INDEX_CLEANUP_APPROVAL.md` and explicit approval of each exact database, collection, index name, key specification and options. Do not drop an index while an audit is blocked or based only on saved outputs.

Two-institute behavior must be exercised only in an isolated test database. The readiness audit is inspection only. It does not create institutes, tenant data, or test accounts; do not run test writes against production.

## Sharing output safely

Share the command output after removing any usernames, emails, private hostnames, file paths you consider sensitive, and any unexpected URI-like text. Never share `.env`, full connection strings, tokens, passwords, or unredacted connection errors. Preserve result labels and error codes so blockers can be diagnosed.
