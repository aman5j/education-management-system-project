# Website Editor Institute Isolation — Complete Task Report

Date: 2026-12-06  
Overall status: **PARTIAL**

## Repository state

- Repository: `aman5j/education-management-system-project`, branch `main`.
- Local HEAD and cached `origin/main`: `be1918660dccd173390e23ed038df923b6056de6`.
- This is the commit the task identifies as previously verified. The worktree was clean before this task's changes.
- Current GitHub `main` verification is **BLOCKED**. Read-only `git ls-remote origin refs/heads/main` failed: `Failed to connect to github.com port 443`. No pull, reset, stash, checkout, commit, or push was performed.
- The older reports cite `812530c4d342c76ce76f0fe327b343562a36f692`; that is a historical baseline in those reports, not the local HEAD inspected for this update.

## All 16 modules

| Module | Controller isolation | Image/relationship validation | Integration tests | Status |
|---|---|---|---|---|
| Header | Trusted institute settings reads/creates/upserts | No cross-document image relationship | Own public/admin reads and updates; spoof/auth checks | PASS |
| Menu | Trusted institute settings reads/creates/upserts | Embedded menu records | Own public/admin reads and updates; spoof/auth checks | PASS |
| Banner | Trusted settings context; image read/delete use institute and version | Upload, retrieval, replacement and cleanup; cleanup checks all eight image-backed settings | Upload/replacement/reorder/delete, foreign retrieval/delete/reorder, failed upload, public output | PASS |
| Category Highlights | Trusted settings context | Own image versions verified; cleanup checks all image-backed settings | Own/foreign image lifecycle, removal, shared-reference preservation, public output | PASS |
| Course Categories | Trusted settings context | Category selection and public query scoped by institute | Own Category accepted; foreign Category rejected | PASS |
| Trending Courses | Trusted settings context | Course selection and public Course/Batch queries scoped by institute | Own/foreign Course checks; public A/B Course and Batch status isolation | PASS |
| Study Resources | Trusted settings context | Every image version checked against current institute | Own/foreign upload, retrieval, save, replacement, rejection, removal and public output | PASS |
| Certificate Section | Trusted settings context | Image version existence checked with institute ID | Own/foreign upload, retrieval, save, replacement, rejection, removal and public output | PASS |
| Partners | Trusted settings context | Image versions checked with institute ID and JPEG type | Own/foreign upload, retrieval, save, replacement, rejection, removal and public output | PASS |
| Placement Stories | Trusted settings context | Image versions checked with institute ID and JPEG type | Own/foreign upload, retrieval, save, replacement, rejection, removal and public output | PASS |
| Our Team | Trusted settings context | Image versions checked with institute ID and JPEG type | Own/foreign upload, retrieval, save, replacement, rejection, removal and public output | PASS |
| Free Videos | Trusted institute settings reads/creates/upserts | Embedded content | Own public/admin reads and updates; spoof/auth checks | PASS |
| Careers | Trusted institute settings reads/creates/upserts | Embedded content | Own public/admin reads and updates; spoof/auth checks | PASS |
| Testimonials | Trusted settings context | Image versions checked with institute ID and JPEG type | Own/foreign upload, retrieval, save, replacement, rejection, removal and public output | PASS |
| Contact Us | Trusted settings context; public InstituteSettings and Course queries scoped | InstituteSettings is selected by trusted institute ID | Own public/admin updates; A/B InstituteSettings public data isolation | PASS |
| Footer | Trusted settings context; public InstituteSettings query scoped | InstituteSettings is selected by trusted institute ID | Own public/admin updates; A/B InstituteSettings public data isolation | PASS |

Source review covered controller queries and writes, module routes, model ownership/index declarations, tenant middleware order, frontend service URLs, and public WebsitePage integration. All Website Editor settings models declare a unique `{instituteId:1,key:1}` index. These declarations do not establish actual deployed indexes. `WebsiteBannerImage.version` remains globally unique; no index change was made. Ownership fields remain nullable/default-null for compatibility pending snapshot inventory.

## Confirmed defects fixed

1. **Banner image cleanup could remove an image still used by another section in the same institute.** In `backend/src/controllers/websiteBanner.controller.js:210-217,257-265`, slide replacement and deletion removed by institute/version after considering only the Banner reference. Both paths now check all eight Website Editor image-reference collections before deleting. HTTP regression coverage at `backend/test/websiteEditorIsolation.integration.test.js:501-552` proves an eligible unreferenced image is cleaned, a foreign slide cannot be deleted, and a foreign image remains intact.
2. **Category Highlights image cleanup could remove an image still used by another section in the same institute.** In `backend/src/controllers/websiteCategoryHighlight.controller.js:253-275`, obsolete icons were deleted based only on the new Category Highlights payload. Cleanup now checks all image-backed settings collections first. The regression test at `backend/test/websiteEditorIsolation.integration.test.js:553-570` saves one image to Category Highlights and Certificate Section, removes the highlight reference, and verifies the image still loads.

Shared helper: `backend/src/utils/websiteEditorImageReferences.js:1-28`. The final image deletion predicates continue to include trusted `instituteId` and `version`. The earlier Category Highlights foreign-version persistence fix remains present and is exercised by the existing HTTP regression at `backend/test/websiteEditorIsolation.integration.test.js:348-362`.

No confirmed tenant-isolation defect was found in the other module controller queries reviewed. No schema, deployed index, frontend, Exam Result, Subject Question Bank, Student Portal, or platform-auth changes were made.

## Image lifecycle results

The HTTP integration suite passed **16/16 tests** on `ems_website_editor_security_test_1796545955140_889ea249`.

- **Banner:** A/B upload and own retrieval passed; cross-institute retrieval rejected; own replacement and reordering passed; foreign reorder/delete rejected; failed upload left settings unchanged; public output matched each institute; eligible cleanup removed unreferenced versions. Banner accepts uploaded file bytes and a slide key, not a client-supplied image version, so arbitrary foreign-version substitution is not a supported operation.
- **Category Highlights:** A/B upload, own retrieval, cross-institute retrieval rejection, own save/replacement, foreign image rejection, reference removal, safe eligible cleanup, and shared cross-section reference preservation passed.
- **Study Resources, Certificate Section, Partners, Placement Stories, Our Team, Testimonials:** A/B upload and own retrieval passed; foreign retrieval and foreign version save/replacement rejected; own save/replacement and reference removal passed; public responses stayed institute-specific. These modules have no standalone image DELETE route; removing references leaves image binaries stored for manual/reference-safe cleanup.
- All rejected image-reference updates left A and B settings unchanged, and B's image stayed retrievable.

Existing API paths, response forms, and `/api/website-editor/banner-image/:version` URLs were preserved. Frontend service/component files were not changed; the service contains no `instituteId` payload field.

## Database audit and duplicate-key report

- The Website Editor HTTP suite used the generated local test database named above; its records are test fixtures, not shared application data.
- The read-only ownership audit was **not run against a database**. No separately supplied isolated snapshot exists. Missing/null ownership totals, orphan counts, duplicate groups, image reference inventory, and actual indexes for `education_management_system` are therefore **BLOCKED / UNKNOWN**.
- The audit script accepts only an explicit local URI with database prefix `ems_website_editor_audit_`, refuses production mode, verifies the connected database identity, and never falls back to `MONGO_URI`. Missing-URI and wrong-prefix checks refused before connecting. No migration, record write, or index operation was performed.
- Duplicate-key screenshot error: **UNRESOLVED**. The originating endpoint, request, collection, and index evidence were not available. No records or indexes were changed.

## Verification

| Check | Result |
|---|---|
| `npm run test:website-editor-isolation` | PASS — 16 passed, 0 failed |
| `npm run test:student-portal-isolation` | PASS — 11 passed, 0 failed |
| Frontend `npm run build` | PASS — existing large-chunk advisory |
| Frontend `npm run lint` | PASS — existing warnings |
| Backend `npm run lint` | BLOCKED — ESLint 9 requires `eslint.config.*`, not present |
| `node --check` on six changed JavaScript files | PASS |
| `git diff --check` | PASS after all tracked report and source updates |
| Read-only ownership audit | BLOCKED — no approved snapshot; URI guards verified without connecting |
| GitHub `main` check | BLOCKED — GitHub port 443 unavailable |

## Files changed

- `backend/src/utils/websiteEditorImageReferences.js` — same-institute image reference lookup across all eight settings collections.
- `backend/src/controllers/websiteBanner.controller.js` — preserve images still referenced after slide replacement/deletion.
- `backend/src/controllers/websiteCategoryHighlight.controller.js` — preserve images still referenced after highlight updates.
- `backend/src/app.js` — bypass global API rate limit in `NODE_ENV=test` only, so the HTTP regression sequence remains deterministic; production limit unchanged.
- `backend/test/websiteEditorIsolation.integration.test.js` — full eight-module image lifecycle and related public/relationship regressions.
- `backend/scripts/websiteEditorInstituteIsolationAudit.js` — restrict audit targets to approved audit-prefix databases and report cross-collection shared image references.
- `WEBSITE_EDITOR_INSTITUTE_ISOLATION_FINAL_AUDIT.md` — appended current task results while retaining historical baseline.
- `WEBSITE_EDITOR_INSTITUTE_ISOLATION_IMPLEMENTATION_REPORT.md` — appended implementation and verification update.
- `WEBSITE_EDITOR_TWO_INSTITUTE_REGRESSION_REPORT.md` — appended current HTTP test coverage/results.
- `WEBSITE_EDITOR_DATABASE_OWNERSHIP_AUDIT.md` — documented stricter guard and blocked snapshot audit.
- `WEBSITE_EDITOR_COMPLETE_INSTITUTE_ISOLATION_REPORT.md` — this consolidated report.

## Remaining gaps and final status

- GitHub `main` could not be checked live; local HEAD equals the task's previously verified commit and cached `origin/main`.
- The shared database ownership and deployed index audit awaits a separately supplied, explicitly approved isolated local snapshot.
- Backend lint remains blocked by missing ESLint 9 configuration.
- The duplicate-key error remains untraced.

**PARTIAL** — local implementation and HTTP regression checks pass, but remote state and shared database ownership/index state are not verified.

## Phase 6.2C — shared database audit update

The repository inspected for this phase is local `main` at `da28b946b9797da881396d8305f1d813288843bf`; cached `origin/main` matches. GitHub remained unreachable on port 443. Initial worktree state was clean.

No approved isolated snapshot or explicit `EMS_WEBSITE_EDITOR_AUDIT_URI` was supplied. The audit script was invoked without the URI and stopped with `BLOCKED: Set EMS_WEBSITE_EDITOR_AUDIT_URI explicitly.` It made no MongoDB connection; therefore no database reads or writes, migrations, or index operations occurred. Audit was not run twice. The prior test database results are historical test-fixture evidence only. The shared `education_management_system` database remains NOT AUDITED.

During source inspection, a confirmed audit-script reporting defect was found and corrected: using `<missing>` as an institute-ID sentinel could falsely match an unowned settings reference with an unowned image. The script now matches references only when both records have a BSON ObjectId institute ID, and it reports unknown-owner references separately. It also emits a valid-ObjectId-type count, expected-versus-present exact unique-index information, and other actual unique indexes for compatibility review. Script syntax passed and `git diff --check` passed. No application code or database data/indexes changed.

All snapshot ownership counts, duplicate groups, actual indexes and unique-index conflicts, image inventory, same-institute unresolved references, and unreferenced-image review counts remain **UNKNOWN** for lack of an approved snapshot. **Phase 6.2C status: BLOCKED** pending a separately supplied local audit database URI.
