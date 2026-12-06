# Website Editor Institute Isolation Implementation Plan (Phase 6.2 Proposal)

Status: proposal only; no code changed. Based on read-only audit dated 2026-12-06. The local `main` and GitHub `main` both point to `61454f8d1648045d3a11dac1cf5c2bc597b97fe7`.

## Guardrails

- Preserve the shared MongoDB architecture, current middleware, route shapes, request/response contracts, and UI behavior.
- Continue deriving ownership only from `req.institute.instituteId`; never trust request body, query, URL, or custom header tenant IDs.
- Do not change Exam Result or Subject Question Bank.
- Do not change the global User.email unique index or authentication strategy as part of this phase.
- No migration or record updates until a separately reviewed ownership inventory and compatibility plan exist.

## Ordered work

1. **Banner/shared image storage (recommended first).** Review deployed `WebsiteBannerImage` indexes and legacy image rows using a read-only snapshot; determine safe ownership for null-tenant images; document current references in each settings collection. Only then propose required schema/index changes. If a later change is authorized, retain old reads/API shapes, ensure every image retrieval/deletion/upload uses trusted tenant context, and test rollback/index compatibility before any migration.
2. **Two-institute test harness.** Reuse Node test conventions and isolated database protection, but add a dedicated Website Editor suite that refuses non-local/non-test DB URIs. Seed institutes, admin accounts, settings, courses/categories and images independently. Never use production DB.
3. **Run modules by shared-controller patterns.** Header/Menu, embedded settings (Free Videos, Careers, Footer, Contact), image-backed modules (Category Highlights, Study Resources, Certificate Section, Partners, Placement, Team, Testimonials), then Course Categories/Trending Courses populated refs.
4. **Fix only proven regressions.** Make narrowly scoped changes, retain existing response envelopes, and capture before/after contracts. No source modification is authorized by this audit request.
5. **Database inventory.** Create/read-only aggregation output for every relevant settings collection and `WebsiteBannerImages`: total rows, missing/null instituteId, and unverified owner mappings. Keep it read-only and avoid automatic assignment/deletion.

## Acceptance gates

- All route groups pass own-institute read/write tests.
- All foreign settings IDs, image versions, slide keys, content IDs, and selected references are denied or ignored safely.
- Frontend spoof values cannot affect the selected tenant.
- Admin calls reject unauthenticated, non-admin, missing-domain and cross-domain JWT contexts.
- Public host/domain requests return only that domain's content, and image IDs do not retrieve another institute's image.
- Relevant settings have tenant-scoped unique indexes; image index changes are considered only after data/index state review.
- Existing UI behavior and response contracts pass regression assertions.
- Legacy row counts and manually verified ownership are documented before any data remediation.

## Expected source areas (to inspect again before implementation)

Backend controllers/routes/models: `backend/src/controllers/website*.controller.js`, `backend/src/routes/website*.routes.js`, `backend/src/models/Website*.js`; institute resolution/auth: `backend/src/middleware/resolveInstitute.middleware.js`, `backend/src/middleware/auth.middleware.js`, `backend/src/app.js`; image upload: `backend/src/middleware/websiteBannerUpload.js`; frontend API/UI: `frontend/src/services/websiteEditorService.js`, `frontend/src/pages/admin/website-editor/**`, public consumers under `frontend/src/pages/public/**`.

This plan is not authorization to implement. Wait for the user's explicit Phase 6.2 approval.
