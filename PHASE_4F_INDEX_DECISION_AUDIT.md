# EMS Phase 4F.5.3 — Index Decision Audit

## Post-audit review (2026-12-04)

The requested fresh output files for `phase4fBackupAudit.js`, `phase4fDatabaseCapacityAudit.js`, `phase4fCompleteIndexDecisionAudit.js`, `phase4fRoleReferenceAuditFinal.js`, `phase4fTwoInstituteReadinessAudit.js`, and `phase4fFinalVerification.js` are not present in the repository. The only saved database output is `backend/phase4f-final-preflight.txt` and the earlier `backend/phase4f-preflight-output.txt`; neither includes fresh `$indexStats`, `accesses.since`, query explains, role references, full capacity, or two-institute evidence. Therefore the existing decision table below is historical/provisional. It is not sufficient to issue a removal proposal supported by all of the required evidence.

### Current candidate classifications

No candidate meets the required evidence standard of exact live options + access count/timestamp + source declaration + actual controller query + winning explain index + relevant data/ownership. Thus no candidate is classified `PROPOSE REMOVAL` from this post-audit review. For every candidate below the auditable classification is **BLOCKED** until a fresh complete audit output is captured. The source/live observations below guide investigation only.

| Candidate(s) | Classification | Missing evidence / specific concern |
|---|---|---|
| `students.rollNo_1`, `students.email_1`, `students.unique_nonempty_student_email` | BLOCKED | Saved inventory reports global unique specs and scoped compound replacements, with zero scoped duplicates. Fresh usage/since and representative scoped controller-query explain are absent. Verify sparse/partial behavior and email query shape. |
| `payments.receipt_no_1` | BLOCKED | Saved inventory reports global unique plus scoped unique and 31 payments; no fresh usage/timestamp or explain for receipt lookup/payment controller paths. |
| `roles.name_1` | BLOCKED | Global unique conflicts conceptually with institute-local role names; scoped partial unique exists. Fresh role-reference ownership evidence, usage/since, and actual role query explain are absent. Preserve global system roles. |
| `supportcounters.name_1` | BLOCKED | Scoped unique matches the upsert pattern, but fresh upsert/query explain and usage/since are absent. |
| `supporttickets.ticketNumber_1` | BLOCKED | Source has `ticketNumber: { index: true }`, so Mongoose may recreate a nonunique single-field index. Fresh complete `$or` regex + sort explain and usage/since absent. The scoped unique index does not establish the search index is redundant. |
| `key_1` on all 16 Website Editor settings collections | BLOCKED | Saved inventory says root unique `{key:1}` and scoped `{instituteId:1,key:1}` are present; controllers query root institute/key. Fresh per-collection stats and explain evidence absent. Keep exact collection list in historical table below. |
| `institute_key_unique` over all 13 nested arrays | BLOCKED | Saved inventory flags nested unique multikey paths. Fresh element ownership/type counts, actual query usage/explains, and index stats are absent. Do not infer unused from zero accesses. |

The 13 nested arrays are `slides`, `jobs`, `items` (category highlight), `listItems`, `columnOneLinks`, `videos`, `quickLinks`, `items` (menu), `logos`, `stories`, `items` (study resources), `members`, and `testimonials`. Nested `instituteId` ownership and repeated keys across different roots must be reviewed per collection. The saved 2026-12-03 inventory reports one root document in each Website settings collection; that is insufficient evidence for cross-institute behavior.

**No automatic deletion is prepared or authorized.** Run `node scripts/phase4fCompleteIndexDecisionAudit.js` only after platform/tenant database selection is verified and the connection environment is safe. Preserve its complete output privately, then compare every candidate with exact model/controller source and actual query plans before revising these classifications. `accesses.ops === 0` alone never supports removal.

Audit date: 2026-12-03

## Scope and evidence status

At the start of this toolkit update, local `main` is `2d9928e8c4315ee62baf2ccf48b860f084f3b2f5`; connected GitHub reports latest `main` at `42a045a5e9258ff096869788488548ea980a86e3`. The remote `main` commit is the second parent of local `HEAD`; local `main` includes it and is two local commits ahead per branch tracking. No synchronization operation was performed. The latest saved successful index-check output available in the repository is [phase4f-final-preflight.txt](backend/phase4f-final-preflight.txt), timestamped 2026-12-03 08:18:54 UTC. It reports database `education_management_system`, read-only mode, and `RESULT: PASS — read-only inventory complete; legacy indexes are retained`.

That saved output contains the exact index inventory and index-creation preconditions, but it does **not** contain `$indexStats`, timestamps, nested-array element counts, role-reference results, or explain plans. A fresh `node scripts/phase4fLegacyIndexEvidence.js` attempt failed before connecting with `querySrv ETIMEOUT _mongodb._tcp.cluster0.5wpximp.mongodb.net`. I did not retry the planner or role audit after that same connection failure. Therefore, decisions below are recommendations from the saved live index check plus current source; usage and execution-plan evidence remain open.

No indexes or documents were changed. No `--apply` command was run. No removal is approved by this audit. The new executable audit is [phase4fCompleteIndexDecisionAudit.js](backend/scripts/phase4fCompleteIndexDecisionAudit.js); run it manually only after the exposed MongoDB credential has been rotated. It collects fresh usage/timestamps, duplicate and nested data summaries, and read-only explain results. Do not treat this script's creation as fresh live evidence.

## Saved live data and replacement-index results

The saved `phase4InstituteUniqueIndexes.js --check` output contains 21 target-collection rows. Across those targets it reports 1,177 documents total. The five scalar collections contain: students 1,117; payments 31; roles 6; support counters 1; support tickets 6. Each of the 16 Website Editor settings collections has one root settings document.

For all 21 targets, the output reports zero missing, null, or invalid root `instituteId` values. Scoped duplicate groups are zero for the checked fields. Expected scoped unique indexes are present and pass in all 21 collections: named as declared in source in 18 collections and present under the equivalent name `institute_key_unique` in three settings collections (`websitecontactsettings`, `websitecoursecategorysettings`, `websitetrendingcoursesettings`). The role audit row reports zero documents excluded by the role partial-index filter.

These checks show current root data is compatible with the scoped replacements. They do not prove two-institute operation: there is only one root Website Editor settings document per collection in the saved output, and the current number/readiness of institutes was not obtained.

## Candidate decisions

`Usage / since` and `explain` are marked unavailable where they were not present in the saved output. The classifications are therefore proposed directions, not approval to remove indexes.

| Collection and live index | Exact live specification | Scoped replacement and source/query dependency | Data / usage / plan evidence | Decision and reason |
|---|---|---|---|---|
| `students.rollNo_1` | `{ rollNo: 1 }`; `unique: true`, `sparse: true`, no partial filter | `institute_rollNo_unique`: `{ instituteId: 1, rollNo: 1 }`, unique. Student creation checks `{ rollNo, instituteId }`; source has no field-level `index: true` for `rollNo`. | 1,117 docs; no scoped duplicate roll numbers or root ownership gaps. Usage/since and explain unavailable. | **PROPOSE REMOVAL** of the global unique constraint: it rejects a roll number reused by another institute, while the scoped unique replacement is present. `sparse: true` alone is not a source index declaration in this schema; verify model initialization before execution. |
| `students.email_1` | `{ email: 1 }`; `unique: true`, `sparse: false`, no partial filter | `institute_email_unique`: `{ instituteId: 1, email: 1 }`, unique. Student email is also in the text index; source has no standalone unique/index declaration on this field. | Scoped duplicate group is zero. Usage/since and explain unavailable. | **PROPOSE REMOVAL** of the global unique constraint: it prevents the same email being used by distinct institutes. The scoped unique replacement is present. |
| `students.unique_nonempty_student_email` | `{ email: 1 }`; `unique: true`, `sparse: false`, partial filter `{ email: { $type: "string", $gt: "" } }` | Same scoped replacement as above. No matching standalone partial index is declared in the current model. | Scoped duplicate group is zero. Usage/since and explain unavailable. | **PROPOSE REMOVAL**: it independently imposes global uniqueness on nonempty string emails and conflicts with tenant-scoped uniqueness. Keep the text-search index and scoped replacement. |
| `payments.receipt_no_1` | `{ receipt_no: 1 }`; `unique: true`, `sparse: false`, no partial filter | `institute_receipt_unique`: `{ instituteId: 1, receipt_no: 1 }`, unique. Payment duplicate checks include `instituteId`; receipt search is also implemented. No field-level index declaration exists on `receipt_no`. | 31 docs; zero scoped duplicate receipt numbers and root ownership gaps. Usage/since and explain unavailable. | **PROPOSE REMOVAL** of the global unique constraint: receipt numbers are institute-owned and may repeat across institutes. The scoped unique replacement is present; confirm the receipt-search plan before execution. |
| `roles.name_1` | `{ name: 1 }`; `unique: true`, `sparse: false`, no partial filter | `institute_role_name_unique`: `{ instituteId: 1, name: 1 }`, unique, partial filter `{ instituteId: { $type: "objectId" } }`. Role controller name checks include authenticated `instituteId`. | 6 docs; zero scoped duplicate names; saved check reports zero roles excluded by the partial index. Role-reference audit, usage/since, and explain unavailable. | **PROPOSE REMOVAL**, contingent on the role-reference audit: the global unique constraint blocks same-named institute roles. The scoped partial replacement preserves the intended global/system-role distinction. |
| `supportcounters.name_1` | `{ name: 1 }`; `unique: true`, `sparse: false`, no partial filter | `institute_support_counter_unique`: `{ instituteId: 1, name: 1 }`, unique. Counter upserts use `{ name: "support_ticket", instituteId }`. No standalone field index is declared. | 1 doc; zero scoped duplicate names and root ownership gaps. Usage/since and explain unavailable. | **PROPOSE REMOVAL** of the global unique constraint: each institute needs its own `support_ticket` counter. The scoped replacement matches the atomic upsert filter. |
| `supporttickets.ticketNumber_1` | `{ ticketNumber: 1 }`; `unique: true`, `sparse: false`, no partial filter | `institute_ticket_number_unique`: `{ instituteId: 1, ticketNumber: 1 }`, unique. The schema still has `ticketNumber: { index: true }`; if the live unique index is removed, Mongoose can declare a **nonunique** `{ ticketNumber: 1 }` index. Admin search filters by institute and uses an unanchored, case-insensitive ticket-number regex within `$or`, then sorts by `lastMessageAt` and `createdAt`. | 6 docs; zero scoped duplicate ticket numbers and root ownership gaps. Usage/since and the real query plan unavailable. | **INVESTIGATE** the global unique option before removal. The global uniqueness conflicts with institute-local counters, but preserve or deliberately adjust the nonunique search index only after checking the actual plan and Mongoose initialization behavior. |

### Website settings root `key_1` candidates

Every row below has exact live key `{ key: 1 }`, `unique: true`, `sparse: false`, and no partial filter. Each collection has one root document and zero scoped duplicate `key` groups in the saved check. Current models declare a unique root `{ instituteId: 1, key: 1 }` index; controllers read and update settings by `{ key: "default", instituteId: req.institute.instituteId }`. No field-level root `key: { index: true }` declaration was found. Usage/since and actual explain plans were not captured.

| Collection / replacement index in live inventory | Decision |
|---|---|
| `websitebannersettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — global uniqueness on the shared `default` key conflicts with one settings record per institute. |
| `websitecareersettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websitecategoryhighlightsettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websitecertificatesectionsettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websitecontactsettings.key_1` → equivalent `institute_key_unique` | **PROPOSE REMOVAL** — the live `institute_key_unique` is the exact scoped unique replacement under a different name. |
| `websitecoursecategorysettings.key_1` → equivalent `institute_key_unique` | **PROPOSE REMOVAL** — exact scoped replacement under a different name. |
| `websitefootersettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — global key uniqueness conflicts with institute-local settings. |
| `websitefreevideosettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websiteheadersettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websitemenusettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websitepartnersettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websiteplacementsettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websitestudyresourcesettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websiteteamsettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websitetestimonialsettings.key_1` → `institute_settings_key_unique` | **PROPOSE REMOVAL** — same scope conflict; scoped replacement present. |
| `websitetrendingcoursesettings.key_1` → equivalent `institute_key_unique` | **PROPOSE REMOVAL** — exact scoped replacement under a different name. |

### Nested Website Editor multikey candidates

The saved live check shows each `institute_key_unique` below as a unique, nonsparse compound index with no partial filter. The arrays are nested inside the root settings document:

| Collection / exact index key | Schema and controller dependency | Decision |
|---|---|---|
| `websitebannersettings.institute_key_unique` — `{ slides.instituteId: 1, slides.key: 1 }` | `slides` has nested `key`, not nested `instituteId`; banner operations select the parent by authenticated root `instituteId`. | **PROPOSE REMOVAL** — not a supported tenant key in the model/controller and cannot enforce per-institute uniqueness as intended. |
| `websitecareersettings.institute_key_unique` — `{ jobs.instituteId: 1, jobs.key: 1 }` | `jobs` has nested `key`, not nested `instituteId`; settings queries use root institute scope. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websitecategoryhighlightsettings.institute_key_unique` — `{ items.instituteId: 1, items.key: 1 }` | `items` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websitecertificatesectionsettings.institute_key_unique` — `{ listItems.instituteId: 1, listItems.key: 1 }` | `listItems` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websitefootersettings.institute_key_unique` — `{ columnOneLinks.instituteId: 1, columnOneLinks.key: 1 }` | `columnOneLinks` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websitefreevideosettings.institute_key_unique` — `{ videos.instituteId: 1, videos.key: 1 }` | `videos` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websiteheadersettings.institute_key_unique` — `{ quickLinks.instituteId: 1, quickLinks.key: 1 }` | `quickLinks` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websitemenusettings.institute_key_unique` — `{ items.instituteId: 1, items.key: 1 }` | Menu item schemas have nested `key`, not nested `instituteId`; menu updates select root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websitepartnersettings.institute_key_unique` — `{ logos.instituteId: 1, logos.key: 1 }` | `logos` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websiteplacementsettings.institute_key_unique` — `{ stories.instituteId: 1, stories.key: 1 }` | `stories` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websitestudyresourcesettings.institute_key_unique` — `{ items.instituteId: 1, items.key: 1 }` | `items` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websiteteamsettings.institute_key_unique` — `{ members.instituteId: 1, members.key: 1 }` | `members` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |
| `websitetestimonialsettings.institute_key_unique` — `{ testimonials.instituteId: 1, testimonials.key: 1 }` | `testimonials` has nested `key`, not nested `instituteId`; controller updates root settings by institute and key. | **PROPOSE REMOVAL** — same multikey/scope mismatch. |

For all 13 arrays, the source schemas do not declare nested `instituteId`, and no application query references these nested `.instituteId` paths. A prior user-provided audit finding says nested `instituteId` values are missing. The saved index-check file confirms definitions, but does not contain array-element counts; the current evidence audit could not reconnect to independently recount them.

MongoDB unique multikey indexes enforce uniqueness across documents, not duplicate array values within one document. With the nested `instituteId` component missing, these indexes do not implement the intended per-institute nested uniqueness and may instead collide on repeated nested keys across different root documents. The application does not query these nested paths. Removal is therefore proposed, but the unavailable `$indexStats` and current nested-data inventory remain required before an approval request.

## Mongoose recreation and source findings

- `Student.rollNo` has `sparse: true` but no `index: true`; no standalone roll-number declaration was found. Student email has no standalone unique declaration. Both institute compound indexes and the text index remain in source.
- `Payment.receipt_no`, `Role.name`, and `SupportCounter.name` have no standalone `index: true` declarations; their scoped unique compound indexes remain in source.
- `SupportTicket.ticketNumber` still has `index: true`. Removing the live unique index without changing source may recreate the standalone key as **nonunique**. Do not edit the source or drop the index until a real query plan establishes whether the single-field index should remain nonunique.
- Website settings models declare parent-level `{ instituteId: 1, key: 1 }` unique indexes. Nested array schemas declare keys but no nested `instituteId` or nested index.

## Backup, capacity, and two-institute readiness

- Tenant archive: present, readable, 7,815,822 bytes. The MongoDB Database Tools `mongodump`/`mongorestore` are not available here, so I could not repeat a restore dry-run or verify archive contents. A prior report records a dry-run success; it is not independently confirmed by this audit.
- `ems_platform`: presence and separate backup requirement remain unverified because no current connection was established. The platform connection is separate in source.
- Collection capacity: the saved index check covers 21 target collections, not the whole database. Current total collection count and remaining Atlas capacity are **unknown**. The earlier report cited an approximate 499-collection count; it is not current evidence.
- Two-institute readiness: active/ready institute count, users, roles, and isolated test database were not verified. Do not provision test records on the current evidence.

## Exact remaining evidence before approval

1. Restore a working Node-to-Atlas connection, then run the planner and role-reference audit read-only. Record `$indexStats` usage counts and `accesses.since` for every candidate.
2. Capture `executionStats` explain plans for representative scoped student, payment, role, counter, Website settings, and support-ticket queries. The support-ticket search plan must include its real regex/OR filter and sort.
3. Recount the 13 nested arrays and nested `instituteId`/`key` types from the live database. Do not edit nested documents.
4. Verify role references/global roles, current total collection capacity, `ems_platform` backup coverage, and a safe isolated two-institute environment.
5. Present exact collection/index removal operations for explicit user approval. No removal is approved here.

**Decision audit status: PARTIAL — exact live definitions and root data checks are available from the saved read-only inventory; usage statistics, explain plans, current nested data, current capacity, and two-institute readiness remain unverified.**
