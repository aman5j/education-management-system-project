# Phase 4F Remaining Work

## Current verdict

**PHASE 4F NOT COMPLETE — BLOCKED**

The execution toolkit is prepared for manual use. Database-dependent requirements are not passed by script creation, prior snapshots, or local source checks.

## Repository snapshot

- Local branch: `main`.
- Local HEAD at preparation: `2d9928e8c4315ee62baf2ccf48b860f084f3b2f5`.
- Latest GitHub `main` inspected through the connected GitHub read-only endpoint: `42a045a5e9258ff096869788488548ea980a86e3`.
- The remote `main` commit is the second parent of local `HEAD`; local `main` includes it and is two local commits ahead per branch tracking. No fetch/merge/reset/checkout was performed; toolkit work stays on the local tree.
- The credential was confirmed by the user as not yet rotated. Rotate before running authenticated database scripts.

## Status by requirement

| Requirement | Status | Evidence or next action |
|---|---|---|
| DNS/TCP/Mongo preflight | NOT RUN for new toolkit | Run `phase4fPreflight.js` from the user's normal PowerShell after credential rotation; it distinguishes DNS, TCP, authentication and database selection. |
| Backup | PARTIAL / BLOCKED | Prior report records a readable 7,815,822-byte tenant archive and prior dry-run claim; neither was independently verified in this execution. Set `PHASE4F_BACKUP_ARCHIVE`, run backup audit, confirm tool availability and separately verify any restore only in a new isolated database. |
| `ems_platform` | BLOCKED | Prior presence/content unknown. Configure `PLATFORM_MONGO_URI` and inspect collections/counts. Treat as a separate backup scope; do not delete it. |
| Collection count/capacity | BLOCKED | Saved inventory covers 21 target collections only. Run capacity audit; Atlas tier/capacity must be checked in Atlas console. |
| Index definitions and data | PARTIAL | Existing saved output in `backend/phase4f-final-preflight.txt` describes 21 targets / 1,177 documents and scoped-index checks. It lacks fresh `$indexStats` periods and explains. Run complete index decision audit. |
| Index usage | BLOCKED | Need per-candidate access count and `accesses.since` from `$indexStats`. |
| Query plans | BLOCKED | Need successful read-only explains for scalar, root settings and actual support ticket query shapes. |
| Role references | BLOCKED | Run final role-reference audit; review global/system role compatibility and orphan references. |
| Two-institute readiness | BLOCKED | Need two existing active, ready institutes, tenant users/roles, and a safe isolated test database. Do not create production test data. |
| Two-institute regression | NOT RUN | Run only in isolated test DB for login/context/scope/denial/duplicate ownership scenarios. |
| Index cleanup | NOT APPROVED | Review `PHASE_4F_INDEX_CLEANUP_APPROVAL.md` after fresh evidence; obtain exact approval before any drop. |
| Local final verification | NOT RUN for toolkit | Run final verification after installing/confirming backend dependencies. Database checks remain separate. |

## Exact manual commands

From PowerShell:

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

See [manual execution guide](backend/scripts/PHASE_4F_MANUAL_EXECUTION_GUIDE.md) for environment variable names, interpreting output and safety boundaries.

## Completion estimate

The local toolkit and documentation are prepared. Phase 4F remains blocked on credential rotation, a successful user-side read-only database audit, backup/platform coverage verification, reviewed index decisions, isolated two-institute regression, and final verification. The elapsed time depends on access to a safe test database and completion of the manual audits; no completion date can be stated from current evidence.
