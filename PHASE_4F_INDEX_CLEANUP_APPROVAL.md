# Phase 4F Index Cleanup Approval Record

Status: **NO INDEX REMOVAL APPROVED**

No cleanup operation is authorized by creating this preparation record. Do not run `dropIndex`, `dropIndexes`, or any cleanup command based on this file alone.

The candidate inventory and current evidence are recorded in [PHASE_4F_INDEX_DECISION_AUDIT.md](PHASE_4F_INDEX_DECISION_AUDIT.md). It identifies the saved live definitions and scoped replacements, but current `$indexStats` counts and timestamps, read-only explain plans, nested-array recount, and fresh role references are not yet available. A new manual audit script now collects those facts after safe connection is available.

## Candidate groups awaiting a complete evidence packet

| Database | Collection/index candidates | Exact key/options source | Replacement/dependency | Required before proposing an operation |
|---|---|---|---|---|
| `education_management_system` | `students.rollNo_1`, `students.email_1`, `students.unique_nonempty_student_email` | See decision audit: `{rollNo:1}` unique+sparse; `{email:1}` unique; `{email:1}` unique with nonempty-string partial filter | Scoped unique indexes on `{instituteId,rollNo}` and `{instituteId,email}`; Student source declarations and query plans | Fresh index specs/options, usage/since, duplicate compatibility across institutes, explains, Mongoose recreation check |
| `education_management_system` | `payments.receipt_no_1` | `{receipt_no:1}` unique | `{instituteId,receipt_no}` unique; payment query plans | Fresh usage/since, scoped collision audit, explain and model recreation check |
| `education_management_system` | `roles.name_1` | `{name:1}` unique | Partial `{instituteId,name}` unique for ObjectId tenant ids; global/system roles must be reviewed | Role-reference/global-role audit, usage/since, explain, current data and model initialization review |
| `education_management_system` | `supportcounters.name_1` | `{name:1}` unique | `{instituteId,name}` unique; counter upsert filter | Usage/since, explain, scoped data compatibility and recreation check |
| `education_management_system` | `supporttickets.ticketNumber_1` | `{ticketNumber:1}` unique | `{instituteId,ticketNumber}` unique; `ticketNumber: index:true` may recreate standalone nonunique index | Exact real query explain including `$or`, regex and sort; usage/since; preserve any needed nonunique search index |
| `education_management_system` | `key_1` in all 16 Website settings collections | `{key:1}` unique | Root `{instituteId,key}` unique; controller selects settings by authenticated root instituteId and key | Fresh usage/since and actual representative root-settings explains for every collection; Mongoose recreation check |
| `education_management_system` | 13 nested `institute_key_unique` indexes | Exact nested key specs are enumerated in the decision audit | Source arrays define keys without nested instituteId; root controller queries are institute-scoped | Fresh nested element/missing-field counts, multikey behavior and usage/since; verify source references and explain; no document edits |

## Exact operation template — not executable approval

Only after all evidence is reviewed and the user explicitly approves each exact index, prepare a separate command listing one exact index at a time, such as:

```javascript
db.getSiblingDB("<approved database>")
  .getCollection("<approved collection>")
  .dropIndex("<approved exact index name>");
```

The placeholders must be replaced only after written approval naming the exact database, collection, index name, key/options and approved operation. No command is currently ready to execute. Never use `dropIndexes()`.

## Remaining prerequisites

1. Rotate the exposed credential before authenticated use, then run the read-only audit toolkit from a Node environment with Atlas connectivity.
2. Review full live index options and `$indexStats` `accesses.since`, duplicates, nested values and representative explain plans.
3. Confirm a verified backup covering the tenant data and separately determine whether `ems_platform` exists and needs its own backup.
4. Obtain explicit exact-index approval before any database modification.
