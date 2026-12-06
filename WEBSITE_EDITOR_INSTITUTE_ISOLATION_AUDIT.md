# Website Editor Institute Isolation Audit

Date: 2026-12-06  
Repository: `aman5j/education-management-system-project`  
Branch: `main`  
Local HEAD: `61454f8d1648045d3a11dac1cf5c2bc597b97fe7`  
GitHub `main`: `61454f8d1648045d3a11dac1cf5c2bc597b97fe7` (matches local HEAD)  
Prior merge SHA supplied in earlier task: `abedb93b2cb70c85804001260c372bdda455e320`; current main is its child.  
Working tree: clean before report creation; no application files changed.

## Scope and method

Read-only source audit of the 16 requested Website Editor modules: controllers, routes, models/index declarations, upload middleware, storage/image retrieval, global institute resolver and app route mount order, frontend API service, and Website Editor UI. No database connection, database query, test execution, or application change was made. No Website Editor integration suite was found. Therefore no module qualifies as PASS (which requires source plus relevant test evidence). Statuses below reflect this limitation and the schema/legacy evidence, not an observed cross-tenant exploit.

Every website settings model has a required-style tenant lookup pattern in controller code, and all 16 settings schemas define unique `{ instituteId: 1, key: 1 }` indexes. The `instituteId` field itself is nullable/default-null in schemas. `WebsiteBannerImage` declares a globally unique `version` index and nullable `instituteId`, with no declared compound tenant index. This permits legacy/unowned documents and leaves migration/index state unverified. Existing controller image lookups and deletes include both `instituteId` and image `version`.

`backend/src/app.js` mounts `resolveInstitute` before the Website Editor route mounts. `backend/src/middleware/resolveInstitute.middleware.js::resolveInstitute` resolves a registered exact hostname (or configured local development institute), and ignores request-supplied institute IDs. `backend/src/middleware/auth.middleware.js::authenticate` checks access-token `instituteId` against resolved context and loads User by `_id + instituteId`; `authorizeRoles("admin")` gates editor routes. The route files expose unauthenticated public GETs and authenticated admin GET/PUT/POST/DELETE as appropriate. Frontend calls are made through `frontend/src/services/websiteEditorService.js`; no tenant ID is required by its API methods.

## Module findings

| Module | Status | Evidence, risk and recommendation |
|---|---|---|
| Header | PARTIAL | `backend/src/controllers/websiteHeader.controller.js::getOrCreateSettings`, `getWebsiteHeaderSettings`, `updateWebsiteHeaderSettings`: `findOne({key:"default", instituteId})` / `findOneAndUpdate({key:"default", instituteId})`; public/admin getters use `req.institute?.instituteId`. `WebsiteHeaderSettings` has compound unique index. `backend/src/routes/websiteHeader.routes.js` gates admin operations. No module integration tests; nullable model ownership and legacy state remain unverified. Require/verify ownership metadata after a safe legacy inventory and exercise two institutes. |
| Menu | PARTIAL | `websiteMenu.controller.js::getOrCreateSettings`, `getWebsiteMenuSettings`, `updateWebsiteMenuSettings` use tenant-filtered settings queries; menu children are embedded. `WebsiteMenuSettings` compound index; `websiteMenu.routes.js` admin auth. Embedded values have no cross-document refs, but no test verifies tenant substitution/spoofing. |
| Banner | PARTIAL | `websiteBanner.controller.js::getOrCreateSettings`, `uploadWebsiteBannerSlide`, `deleteWebsiteBannerSlide`, `getWebsiteBannerImage`: settings are tenant-filtered; image insert assigns trusted tenant; image get/delete use `{instituteId, version}`. `websiteBanner.routes.js` admin gates mutations and leaves public image/settings reads open. `websiteBannerUpload.js` uses memory storage (8 MiB, single image, MIME allowlist); no shared filesystem path. `WebsiteBannerImage.version` is globally unique and `instituteId` nullable, unlike scoped settings indexes. No two-tenant upload/delete/image-ID test; audit index migration and orphan records before changing index. |
| Category Highlights | PARTIAL | `websiteCategoryHighlight.controller.js::getOrCreateSettings`, `updateWebsiteCategoryHighlights`, `uploadWebsiteCategoryHighlightIcon`: tenant-qualified settings/image queries; update deletes removed images with tenant filter. Embedded highlights. Compound settings index; no integration tests or DB inventory. |
| Course Categories | PARTIAL | `websiteCourseCategory.controller.js::getOrCreateSettings`, `getWebsiteCourseCategorySettings`, `updateWebsiteCourseCategorySettings`, public getter: Category selection validation queries `Category.find({instituteId: req.institute?.instituteId, _id: {$in: ids}, status:"Active"})`. `WebsiteCourseCategorySettings` stores Category refs and has compound settings index. Validation is tenant-scoped; no populated-reference or adversarial ID test was found. |
| Trending Courses | PARTIAL | `websiteTrendingCourse.controller.js::getOrCreateSettings`, `getTrendingCourseSettings`, `updateTrendingCourseSettings`, public getter: Course and Batch queries are institute-filtered, selected Course IDs are validated by tenant and status, settings writes tenant-filtered. Course refs in settings; compound index. No test exercises foreign course/batch IDs or populate behavior. |
| Study Resources | PARTIAL | `websiteStudyResource.controller.js::getOrCreateSettings`, `uploadWebsiteStudyResourceImage`, `updateWebsiteStudyResources`: settings/image queries and inserts carry trusted tenant; image ownership is checked against stored image rows. Embedded resource cards. Compound settings index. No integration test checks foreign image ID substitution. |
| Certificate Section | PARTIAL | `websiteCertificateSection.controller.js::getOrCreateSettings`, `uploadWebsiteCertificateSectionImage`, `updateWebsiteCertificateSection`, public getter: tenant-qualified settings and image checks. Compound settings index. Certificate image is stored in shared WebsiteBannerImage collection, whose tenant field is nullable and version index global. No two-tenant image or public-domain test. |
| Partners | PARTIAL | `websitePartner.controller.js::getOrCreateSettings`, `uploadWebsitePartnerLogo`, `updateWebsitePartnerSettings`: settings and image operations scope by trusted tenant; embedded partner assets are checked against tenant rows. Compound settings index. No test of foreign logo IDs. |
| Placement Stories | PARTIAL | `websitePlacement.controller.js::getOrCreateSettings`, `uploadWebsitePlacementImage`, `updateWebsitePlacementSettings`: tenant-filtered settings/image lookup and insertion. Compound settings index. Embedded records; no cross-tenant story/image tests. |
| Our Team | PARTIAL | `websiteTeam.controller.js::getOrCreateSettings`, `uploadWebsiteTeamImage`, `updateWebsiteTeamSettings`: tenant-filtered settings/image lookup and insertion. Compound settings index. Embedded records; no cross-tenant member/image tests. |
| Free Videos | PARTIAL | `websiteFreeVideo.controller.js::getOrCreateSettings`, settings getters/update use trusted tenant in settings query/upsert; records embedded. Compound settings index. No two-tenant checks. |
| Careers | PARTIAL | `websiteCareer.controller.js::getOrCreateSettings`, `updateWebsiteCareerSettings`, public getter: settings reads/writes include trusted tenant; job postings embedded. Compound settings index. No test for cross-tenant job/content substitution or public host routing. |
| Testimonials | PARTIAL | `websiteTestimonial.controller.js::getOrCreateSettings`, `uploadWebsiteTestimonialImage`, `updateWebsiteTestimonialSettings`: tenant-qualified settings/image operations. Embedded testimonials; compound settings index. No test verifies foreign image keys are rejected. |
| Contact Us | PARTIAL | `websiteContact.controller.js::getOrCreateSettings`, `updateWebsiteContactSettings`, `getPublicContactData`: contact settings and associated `InstituteSettings`/`Course` queries use trusted tenant. Compound settings index. Public contact form behavior and spoofing scenarios not integration-tested. |
| Footer | PARTIAL | `websiteFooter.controller.js::getOrCreateSettings`, `updateWebsiteFooterSettings`, public getter: settings and associated `InstituteSettings` queries are tenant-filtered; embedded links. Compound settings index. No cross-tenant tests. |

### Cross-cutting findings

1. **BLOCKED — legacy ownership counts.** Website settings schemas and `WebsiteBannerImage` allow `instituteId` to be absent/null. No database was queried, so counts of legacy rows, totals, and ownership mappings cannot be stated. Do not infer that null rows are safe to expose or assign. Recommended next step: run read-only aggregation against the dedicated/authorized database snapshot for every Website* settings collection plus `WebsiteBannerImages`, then verify ownership manually before any remediation.
2. **PARTIAL — image unique-index scope.** `backend/src/models/WebsiteBannerImage.js` has globally unique `version` and nullable `instituteId`, with no `{instituteId, version}` compound index. Global random UUID uniqueness prevents same-version collision across tenants but does not demonstrate the requested tenant-scoped uniqueness policy. Inspect deployed index state and duplicate/missing-tenant data before proposing an index migration; do not alter index in this audit.
3. **BLOCKED — integration evidence.** Existing test folder includes Student Portal isolation tests, but no Website Editor two-institute tests. Source review alone cannot verify response contracts, denial codes, cross-domain authentication, image storage/deletion behavior, or public website isolation under real requests.
4. **No confirmed cross-tenant data query found in reviewed controller paths.** Settings read/write filters, selected Course/Category validation, and image row operations use `req.institute?.instituteId`. Body/query instituteId spoofing is not used as the ownership predicate. This is a source observation, not a PASS result.

## Requested scenario matrix

| Scenario | Source assessment | Runtime result |
|---|---|---|
| Institute A and B read own settings | Tenant filters present across settings controllers | NOT RUN |
| A reads/updates B settings | Filters appear to prevent by-ID/settings crossover; no record-ID API on settings routes | NOT RUN |
| Cross-institute image ID/version substitution | `WebsiteBannerImage` fetch and mutation queries include instituteId | NOT RUN |
| Cross-institute banner deletion | Slide key is looked up in tenant-specific settings and image deletion includes tenantId | NOT RUN |
| Cross-institute content ID substitution | Course/Category selectors validate within tenant; remaining module data is embedded | NOT RUN |
| Body/query instituteId spoofing | Controllers use resolved `req.institute` for tenant predicates | NOT RUN |
| Cross-domain JWT | `authenticate` rejects token/context institute mismatch and loads user by tenant | NOT RUN |
| Public website content isolation | global resolver precedes public and admin routes; public controller reads use resolved context | NOT RUN |
| Admin role/permission enforcement | routes use `authenticate` and `authorizeRoles("admin")`; fine-grained permission checks not observed | NOT RUN |
| Missing/invalid domain or institute | resolver returns 400/404; local development requires configured ObjectId | NOT RUN |

## Final counts

- Total modules audited: **16**.
- Fully verified modules: **0** (no relevant Website Editor integration tests executed).
- Modules requiring verification/changes: **16 PARTIAL**; no confirmed vulnerable controller query was identified by static review.
- Missing instituteId risks: nullable/default-null model fields across settings and image data; historical record counts and ownership mapping are **BLOCKED pending read-only database audit**.
- Required integration tests: detailed in `WEBSITE_EDITOR_TWO_INSTITUTE_REGRESSION_PLAN.md`.
- Recommended Phase 6.2 starting module: **Banner and shared WebsiteBannerImage**, since it is the shared binary-storage path used by multiple modules and has the clearest index/legacy ownership uncertainty.

No implementation has been performed. Approval is required before Phase 6.2 fixes.

