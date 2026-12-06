# Website Editor Database Ownership Audit

Date: 2026-12-06  
Audit mode: read-only. No inserts, updates, deletes, index creation/drop, or migration were executed.

## Database actually inspected

`ems_website_editor_security_test_1796539185049_f473f5a4` — generated local two-institute integration test database. It is a disposable test fixture, **not** the shared application database `education_management_system` and not production. Command: `npm run audit:website-editor-ownership` with `EMS_WEBSITE_EDITOR_AUDIT_URI` explicitly set to the local test URI.

The script never falls back to `MONGO_URI`; it verifies local host and explicit database prefix before connecting, confirms the actual connected database name, then performs only MongoDB `find`, `countDocuments`, aggregation and `listIndexes` operations.

Script anchors: URI/database validation in `backend/scripts/websiteEditorInstituteIsolationAudit.js:4-63`; read-only ownership counts and orphan checks at `:93-115`; duplicate tenant/key and image version checks at `:116-130`; image reference/unreferenced reconciliation at `:133-149`.

## Collection counts from the test database

All 16 settings collections had the same ownership result: total **2**, with `instituteId` **2**, null **0**, missing **0**, invalid-type **0**, references to absent Institute IDs **0**, duplicate `{instituteId,key}` groups **0**. All had unique index `institute_settings_key_unique` on `{instituteId:1,key:1}`.

| Collection | Total | With instituteId | Null | Missing | Invalid type | No matching Institute | Duplicate tenant/key |
|---|---:|---:|---:|---:|---:|---:|---:|
| websiteheadersettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitemenusettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitebannersettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitecategoryhighlightsettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitecoursecategorysettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitetrendingcoursesettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitestudyresourcesettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitecertificatesectionsettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitepartnersettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websiteplacementsettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websiteteamsettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitefreevideosettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitecareersettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitetestimonialsettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitecontactsettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitefootersettings | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| websitebannerimages | 2 | 2 | 0 | 0 | 0 | 0 | n/a |

## Image audit and indexes

`websitebannerimages`: 2 total images; 2 with instituteId; 0 null, missing, invalid-type or orphan institute references. Duplicate `version` groups: 0. Unresolved references from test settings: 0. Unreferenced fixture images: 0. Actual test DB index: global unique `{version:1}` named `version_1`; no compound `{instituteId,version}` index. Do not infer deployed shared-database indexes from this test DB.

Every settings index observed in this test DB was the expected unique `{instituteId:1,key:1}` index named `institute_settings_key_unique`, plus MongoDB `_id_`.

## Shared database status

**BLOCKED / NOT AUDITED.** The shared database named `education_management_system` was not connected to. No safe, explicitly designated snapshot URI was available and the script deliberately refuses that database name. Therefore real totals, missing/null `instituteId` counts, invalid references, duplicate groups, image references, and deployed index definitions remain unknown. Schema inspection confirms `instituteId` is nullable/default-null in the Website Editor model declarations, so legacy unowned rows remain a risk until the same read-only audit is run against a separately approved isolated snapshot.

No row was assigned ownership, deleted, or modified. An unreferenced image is reported for review only and must not be deleted based solely on this audit.

## Phase 6.2B safety update

The audit guard now accepts only an explicitly supplied URI whose host is local and whose database begins `ems_website_editor_audit_`. The prior `ems_website_editor_security_test_*` allowance was removed. Running without `EMS_WEBSITE_EDITOR_AUDIT_URI` refused before connecting; a local URI with the test prefix was also refused before connecting. The audit still never falls back to `MONGO_URI` and performs no writes or index changes. Its image summary now reports image versions referenced from multiple settings collections for manual review.

No separately supplied approved snapshot was available in this task, so the audit command was not run against any database. In particular, `education_management_system`, its ownership counts, deployed index definitions, and image references remain **BLOCKED / NOT AUDITED**. The Website Editor integration database is intentionally not an allowed ownership-audit target and its test results do not establish database ownership health.

## Phase 6.2C — shared database ownership final audit

Date: 2026-12-06. Local `main` and cached `origin/main` are both `da28b946b9797da881396d8305f1d813288843bf`, matching the latest commit supplied in the task. The worktree was clean before this audit. GitHub could not be independently contacted: `git ls-remote` failed to connect to port 443.

**Audit status: BLOCKED.** No approved snapshot or explicit `EMS_WEBSITE_EDITOR_AUDIT_URI` was supplied. The script was run without that variable and immediately returned `BLOCKED: Set EMS_WEBSITE_EDITOR_AUDIT_URI explicitly.` No MongoDB connection was attempted. No database was read or written, no indexes were inspected, and no audit was run twice. The older test-database findings above remain clearly labeled historical test-fixture results; they are not Phase 6.2C snapshot or production results. `education_management_system` remains NOT AUDITED.

Script review found an accuracy defect: the prior image-reference key encoded missing ownership as the literal `<missing>`, so an unowned settings reference could match an unowned image and appear resolved. The audit script now excludes records without a BSON ObjectId institute ID from owner/version matching and reports those references separately as `referencesWithUnknownInstituteOwnership`. It also reports `validInstituteIdType` independently from missing/null/invalid/orphan counts, the expected unique index keys, whether each exact unique index is present, and other unique indexes for compatibility review. The version and institute ID remain separate components of every valid image-reference key. These are read-only reporting changes; the script does not modify records or indexes.

Verification: `node --check backend/scripts/websiteEditorInstituteIsolationAudit.js` PASS; no-URI guard BLOCKED before connection; `git diff --check` PASS. Because no snapshot was available, all 16 settings collection counts, valid/missing/null/invalid/orphan ownership counts, duplicate groups, actual deployed indexes/unique conflicts, image counts/references, unresolved references, and unreferenced images are **UNKNOWN**. No database writes occurred because no database connection was made.

