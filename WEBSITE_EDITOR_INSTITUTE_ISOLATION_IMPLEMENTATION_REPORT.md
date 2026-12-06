# Website Editor Institute Isolation — Implementation Report

Date: 2026-12-06  
Repository commit: `812530c4d342c76ce76f0fe327b343562a36f692` (local `main` equaled GitHub `main` at start; no Git operation changed refs).  
Final state: **PARTIAL**; no commit or push was made.

## Confirmed issue fixed

`backend/src/controllers/websiteCategoryHighlight.controller.js`, `updateWebsiteCategoryHighlights`:

- Before: validation required `iconUrl` and `iconVersion` together but did not ensure the image belonged to the resolved institute before saving the embedded highlight.
- Change: validate the expected `/api/website-editor/banner-image/:version` URL and maximum version length at lines 182-191; query `WebsiteBannerImage` using trusted `req.institute?.instituteId` plus all submitted versions at lines 211-230 before mutating settings. Reject missing/foreign references with status 400 and the existing `{success:false,message}` response shape.
- Reason: prevent foreign image references from being persisted in another institute's content.
- Regression proof: `backend/test/websiteEditorIsolation.integration.test.js:338-353` submits Institute B's uploaded version in Institute A's highlight settings, asserts 400, verifies A did not persist the version, and confirms B's image remains retrievable by B.
- No other controller changes were justified; all other reviewed image-backed modules already perform institute-filtered image version checks. No image schema/index change was justified without deployed data/index evidence.

## Test and inventory additions

- `backend/test/websiteEditorIsolation.integration.test.js`: HTTP-based two-institute local test; database URI must be local and name must start `ems_website_editor_security_test_`; never uses the application `MONGO_URI` as fallback.
- `backend/scripts/websiteEditorInstituteIsolationAudit.js`: read-only counts, validity/orphan checks, duplicate setting key groups, index definitions and shared-image reference reconciliation. Requires explicit `EMS_WEBSITE_EDITOR_AUDIT_URI`; accepts only local audit/test database prefixes; performs no writes/index changes.
- `backend/package.json`: added `test:website-editor-isolation` and `audit:website-editor-ownership` scripts.

## Exact changed files

1. `backend/package.json`
2. `backend/src/controllers/websiteCategoryHighlight.controller.js`
3. `backend/test/websiteEditorIsolation.integration.test.js` (new)
4. `backend/scripts/websiteEditorInstituteIsolationAudit.js` (new)
5. `WEBSITE_EDITOR_INSTITUTE_ISOLATION_FINAL_AUDIT.md` (new)
6. `WEBSITE_EDITOR_INSTITUTE_ISOLATION_IMPLEMENTATION_REPORT.md` (new)
7. `WEBSITE_EDITOR_TWO_INSTITUTE_REGRESSION_REPORT.md` (new)
8. `WEBSITE_EDITOR_DATABASE_OWNERSHIP_AUDIT.md` (new)

No Exam Result, Subject Question Bank, auth architecture, frontend, User email index, or live database records were changed. Existing Phase 6.1 reports were left intact as historical snapshots.

## Verification

- Website Editor integration suite: **PASS**, 6 tests, 0 failures.
- Existing Student Portal isolation suite: **PASS**, 11 tests, 0 failures.
- Backend JavaScript syntax checks for changed controller and new test: **PASS**.
- Frontend build: **PASS**, Vite emitted a large bundle warning.
- Frontend lint: **PASS**, exit 0 with existing project warnings.
- Backend lint: **BLOCKED**, ESLint 9 requires `eslint.config.js`, which is absent.
- Read-only ownership audit: **PASS on dedicated Website Editor test DB only**; not evidence for shared database.
- `git diff --check`: **PASS**.

The screenshot duplicate-key error remains unresolved because no request trace or safe access to its originating database/index was provided. No index was dropped or changed, and no record was removed.

## Remaining work

- Run the audit script against an explicitly designated, isolated copy/snapshot of `education_management_system`; retain the database name guard and read-only policy.
- Test each image-backed section's own upload and foreign-image substitution path (Study Resources, Partners, Placement Stories, Our Team and Testimonials, in addition to existing Banner, Category Highlights and Certificate coverage).
- Confirm actual deployed indexes, null/missing ownership rows, image reference counts and the duplicate-key screenshot cause before any schema migration or data ownership remediation.

No claim of complete or production verification is made.
