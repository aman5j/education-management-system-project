# Website Editor Institute Isolation — Final Audit

Date: 2026-12-06  
Status: **PARTIAL**  
Repository: `aman5j/education-management-system-project`  
Branch: `main`  
GitHub `main` and local HEAD: `812530c4d342c76ce76f0fe327b343562a36f692`  
Initial worktree: clean; no staged, uncommitted, or untracked user changes were present.

## Scope and evidence

Reviewed all 16 requested module controller/route/model paths, `WebsiteBannerImage` usage, `websiteBannerUpload`, `resolveInstitute`, `authenticate`/`authorizeRoles`, Website Editor service and editor page, public `WebsitePage`, related Category/Course/Batch/InstituteSettings query paths, package scripts, and existing test setup. No database URI or application `.env` value was inspected. No production/shared application database was queried.

**Source conclusion:** settings controller reads and writes use `{key:"default", instituteId}` based on `req.institute?.instituteId`; settings creates pass the resolved institute ID. Category and Course selection validation, public queries, Batch status queries, Contact Us and Footer InstituteSettings queries are tenant-filtered. Image create/read/delete paths reviewed use resolved tenant context and image version. Settings schemas declare `{instituteId:1,key:1}` unique indexes. Their ownership fields are nullable/default-null; the actual shared database's legacy rows and indexes remain unknown.

`backend/src/app.js:313` mounts `resolveInstitute` before Website Editor routes. `resolveInstitute.middleware.js:29-92` resolves the request hostname and sets trusted context. `auth.middleware.js:44-80` verifies token institute equality and loads the User scoped by institute; Website Editor mutations use existing admin authorization in each module route file. Public routes are intentionally unauthenticated and use the resolved institute context.

**Confirmed issue and fix:** `backend/src/controllers/websiteCategoryHighlight.controller.js` checked icon URL/version pairing but did not validate that the version belonged to the current institute before persisting. It now validates the expected existing image URL form and verifies every submitted version with `WebsiteBannerImage.find({ instituteId: req.institute?.instituteId, version: { $in: [...] } })` before saving. A foreign image version now receives the existing 400-style error response, and no foreign image is read/deleted. The regression test proves the foreign reference is rejected and not persisted.

## Module results

| Module | Status | Findings and test coverage |
|---|---|---|
| Header | PASS | `websiteHeader.controller.js`: scoped settings find/create/upsert; access token and tenant-spoof route checks passed. Public/admin paths exercised. |
| Menu | PASS | `websiteMenu.controller.js`: scoped find/create/upsert; public/admin paths exercised with own update and tenant-spoof checks. |
| Banner | PARTIAL | Scoped settings and image create/read/delete; two-institute upload, retrieval, foreign version read and slide-delete substitution tests passed. Deployed indexes/legacy images and replacement failure edges remain unverified. |
| Category Highlights | PASS | `websiteCategoryHighlight.controller.js`: fix validates tenant ownership of submitted icon versions; test rejects B image on A settings and proves no persisted reference. |
| Course Categories | PASS | `websiteCourseCategory.controller.js`: selection and public Category queries include tenant; own selection passed, foreign Category rejected. |
| Trending Courses | PASS | `websiteTrendingCourse.controller.js`: Course and Batch queries include tenant; own selection passed, foreign Course rejected. |
| Study Resources | PARTIAL | Scoped image creation and reference lookup found in source; generic same-tenant update and route spoof tests passed. Section-specific uploads/foreign version cases not individually exercised. |
| Certificate Section | PARTIAL | Scoped image lookups found; foreign image submission rejected in integration test. Own upload/replacement lifecycle not individually exercised. |
| Partners | PARTIAL | Scoped image validation/lookup found; generic settings and auth cases passed. Per-module upload and foreign-logo substitution not individually exercised. |
| Placement Stories | PARTIAL | Scoped image validation/lookup found; generic settings and auth cases passed. Per-module image upload and deletion lifecycle not individually exercised. |
| Our Team | PARTIAL | Scoped image validation/lookup found; generic settings and auth cases passed. Per-member image lifecycle not individually exercised. |
| Free Videos | PASS | Embedded content, no cross-document references; own read/update, public path, spoof and auth checks passed. |
| Careers | PASS | Embedded content, no cross-document references; own read/update, public path, spoof and auth checks passed. |
| Testimonials | PARTIAL | Scoped image validation/lookup found; generic settings/auth tested. Per-testimonial upload and foreign image substitution not individually exercised. |
| Contact Us | PASS | Contact, InstituteSettings and Course queries use resolved tenant; public/admin and spoof checks passed. |
| Footer | PASS | Footer and InstituteSettings queries use resolved tenant; public/admin and spoof checks passed. |

PASS here means the exercised route cases passed and source ownership predicates were verified. PARTIAL identifies section-specific behavior not yet exercised or live-data checks still outstanding.

### Controller and schema source anchors

These line references identify the principal tenant predicates, relationship checks and indexes. The same query scope is used by the corresponding public handlers unless noted.

Controller filenames in the table are under `backend/src/controllers/`; model filenames are under `backend/src/models/`.

| Module | Controller query/update anchors | Model/index anchor |
|---|---|---|
| Header | `websiteHeader.controller.js:71,239` | `WebsiteHeaderSettings.js:122-128` |
| Menu | `websiteMenu.controller.js:102,176` | `WebsiteMenuSettings.js:111-117` |
| Banner | `websiteBanner.controller.js:16,178-179,254-255,321-323` | `WebsiteBannerSettings.js:58-64`; `WebsiteBannerImage.js:6-8,41` |
| Category Highlights | `websiteCategoryHighlight.controller.js:50,211-232` | `WebsiteCategoryHighlightSettings.js:75-81` |
| Course Categories | `websiteCourseCategory.controller.js:8,112-113,129-130,180-181` | `WebsiteCourseCategorySettings.js:39-45` |
| Trending Courses | `websiteTrendingCourse.controller.js:9,27-28,186-187,204-205,253-254` | `WebsiteTrendingCourseSettings.js:39-45` |
| Study Resources | `websiteStudyResource.controller.js:14,236-237,252-253` | `WebsiteStudyResourceSettings.js:49-55` |
| Certificate Section | `websiteCertificateSection.controller.js:30,326-327,353-354` | `WebsiteCertificateSectionSettings.js:114-120` |
| Partners | `websitePartner.controller.js:27,266-267,283-284` | `WebsitePartnerSettings.js:97-103` |
| Placement Stories | `websitePlacement.controller.js:25,279-280,296-297` | `WebsitePlacementSettings.js:97-103` |
| Our Team | `websiteTeam.controller.js:27,296-297,313-314` | `WebsiteTeamSettings.js:104-110` |
| Free Videos | `websiteFreeVideo.controller.js:68,239-240` | `WebsiteFreeVideoSettings.js:98-104` |
| Careers | `websiteCareer.controller.js:24,158-160,287-288` | `WebsiteCareerSettings.js:133-139` |
| Testimonials | `websiteTestimonial.controller.js:28,350-351,368-369` | `WebsiteTestimonialSettings.js:126-132` |
| Contact Us | `websiteContact.controller.js:21,108-109,141-155` | `WebsiteContactSettings.js:48-54` |
| Footer | `websiteFooter.controller.js:24-30,227-228,263-269` | `WebsiteFooterSettings.js:96-102` |

Cross-cutting anchors: `backend/src/app.js:313` applies trusted resolver before module route mounts; `resolveInstitute.middleware.js:29-92` resolves and attaches the context; `auth.middleware.js:44-80` verifies JWT institute and loads the institute-bound account; Website Editor admin route gates are in `backend/src/routes/website*.routes.js` (for example `websiteCategoryHighlight.routes.js:25-36`). Public Website page request handling is `frontend/src/pages/public/WebsitePage.jsx:82-130,309-313`; Website Editor initial load is `frontend/src/pages/admin/website-editor/WebsiteEditor.jsx:608-610`.

## Issues discovered

| Severity/status | File and location | Problem | Resolution |
|---|---|---|---|
| Moderate — fixed | `backend/src/controllers/websiteCategoryHighlight.controller.js:182-191,211-230` | A highlight could retain a foreign `WebsiteBannerImage.version`; delivery remained tenant-filtered, but the foreign reference was persisted. | Validate URL shape and require a same-institute image row before saving; regression test passes. |
| BLOCKED — inventory required | `backend/src/models/Website*.js` ownership additions; example `WebsiteHeaderSettings.js:122-128`; shared image `WebsiteBannerImage.js:41` | `instituteId` permits null/default-null, and actual shared DB rows are unknown. | No schema enforcement or migration until a read-only ownership inventory and compatibility plan exist. |
| UNRESOLVED | Screenshot duplicate-key message; originating endpoint/index unavailable | Could not identify collection, index or request from the message alone. | No records or indexes changed; requires safe request trace and database index evidence. |

## Authentication, frontend, image, and compatibility findings

- Missing, invalid, expired, wrong-institute, non-admin and suspended-account/institute cases were exercised. Unknown-domain and malformed/missing-domain context were exercised. Responses matched existing denial status/code expectations.
- Frontend `websiteEditorService.js` uses established API paths and does not add institute IDs to request payloads. `WebsitePage.jsx` cancels state application after unmount, avoiding late async response writes; editor state is component-local. No frontend changes were needed.
- `WebsiteBannerImage.version` has a global unique index in the schema and test database. This is compatible with current UUID URL design; no compound-index change was made. Image URLs remain `/api/website-editor/banner-image/:version`.
- All 16 settings model declarations have a unique `{instituteId:1,key:1}` index. These declarations do not prove deployment state.
- The screenshot text `A record with the same unique value already exists.` could not be tied to an endpoint/collection without a supplied request trace or the target database. It remains unresolved; no records or indexes were changed.
- Pages Management, Media Library and SEO Settings are UI placeholders routed to `renderSectionControls`'s “coming soon” fallback. They have no implemented backend collection or endpoint in this scope. Future modules should derive tenant ownership from the existing middleware, use tenant compound uniqueness and ownership-filtered asset APIs from first release.

## Database results and limitations

A read-only audit executed against the dedicated local test database `ems_website_editor_security_test_1796539185049_f473f5a4`, seeded by the integration suite. It is not the shared application database. All 16 settings collections had 2 rows each, `2` with ownership and `0` null/missing/invalid/orphan references; each showed a unique `{instituteId:1,key:1}` index and no duplicate tenant/key group. `websitebannerimages` had 2 rows, both owned, no duplicate versions, no unresolved references or unreferenced test images, and a global unique `{version:1}` index.

The audit script refuses non-local hosts and database names outside `ems_website_editor_audit_*` or `ems_website_editor_security_test_*`; it never falls back to `MONGO_URI`. **The shared database `education_management_system` was not inspected.** Real legacy ownership counts, deployed indexes and image references are therefore BLOCKED and must not be inferred from the test counts.

## Test and build results

- **PASS** `node --check src/controllers/websiteCategoryHighlight.controller.js`
- **PASS** `node --check test/websiteEditorIsolation.integration.test.js`
- **PASS** `npm run test:website-editor-isolation`: 6 tests, 6 passed, 0 failed. HTTP integration against a dedicated local Mongo database; 16 module own reads/updates, foreign-domain JWT/admin denials, spoofing, selected foreign references and shared-image checks.
- **PASS** `npm run test:student-portal-isolation`: 11 tests, 11 passed, 0 failed. Existing separate tenant regression suite.
- **PASS** frontend `npm run build`; completed. Vite emitted the existing large-chunk advisory.
- **PASS with warnings** frontend `npm run lint`; exit 0, existing project warnings remain, no frontend files changed.
- **BLOCKED** backend `npm run lint`: ESLint 9 could not find `eslint.config.js`; no backend lint config is configured for this version.
- **PASS** `npm run audit:website-editor-ownership` on the dedicated Website Editor test database, read-only.
- **NOT RUN** shared database audit; no explicitly designated safe snapshot URI was available. No production/live database access attempted.
- **PASS** `git diff --check` (final check; see implementation report).

## Required next step

Keep status **PARTIAL** until the read-only inventory is run against an explicitly approved, isolated snapshot of the shared database and section-specific image workflows receive their additional negative tests. Do not migrate, delete or assign ownership to legacy records based on assumptions.

## Phase 6.2B and master task update

Date: 2026-12-06. Local source inspected: `be1918660dccd173390e23ed038df923b6056de6` on `main`, exactly matching the task's previously verified commit. The worktree was clean before edits. Current GitHub verification remains BLOCKED: `git ls-remote` failed with `Failed to connect to github.com port 443`; cached `origin/main` still resolves to the same local commit. No pull or other ref-changing operation was run.

Completed local HTTP regression coverage for all 16 modules and all eight image-backed modules. The current Website Editor run passed **16/16 tests**; Student Portal passed **11/11**. Additional coverage includes Banner reorder/replacement/deletion, public tenant display, foreign Batch status exclusion, InstituteSettings display for Contact/Footer, and each image module's own/foreign upload, retrieval, save, replacement, rejected foreign update, removal, and public display paths. Modules without image deletion routes are tested for reference removal; their uploaded binaries remain available because no cleanup operation exists.

Confirmed cleanup defect fixed: Banner replacement/deletion and Category Highlights cleanup previously removed an image after checking only the initiating section. Both now query all eight image-backed settings collections for same-institute references before deleting; every delete still filters by trusted institute ID and image version. The regression test verifies a Category Highlights image remains available while Certificate Section references it. Existing foreign-image rejection remains intact.

The ownership audit now accepts only an explicit local `ems_website_editor_audit_*` database; the former test-database exception was removed. It reports cross-collection shared image references. Missing URI and wrong-prefix guard checks both refused to connect. No approved snapshot was supplied, so the shared database audit and deployed index verification remain BLOCKED. The generated Website Editor test database for the final run was `ems_website_editor_security_test_1796545955140_889ea249`; it was not used for the ownership audit.

Checks: frontend build PASS (existing large-chunk advisory); frontend lint PASS with existing warnings; backend lint BLOCKED (ESLint 9 has no `eslint.config.*`); changed JavaScript syntax checks PASS; `git diff --check` PASS. Duplicate-key screenshot remains UNRESOLVED without the originating request/index evidence. Overall status remains **PARTIAL** because current remote HEAD and shared-database ownership/index state could not be verified.
