# Website Editor Two-Institute Regression Report

Date: 2026-12-06  
Result: **PASS for executed local test cases; PARTIAL overall** because deployed database and some individual image workflows remain unverified. Tests ran only against generated local test databases.

## Executed test suite

Command: `npm run test:website-editor-isolation` (backend directory)  
Database: generated local database `ems_website_editor_security_test_1796539185049_f473f5a4` for the final run. Database URI guard rejects non-local hostnames, wrong DB prefixes, and production mode.  
Output: 6 tests, 6 passed, 0 failed, 0 skipped.

Executed assertions:

- Institute A and B each read and update their own Website Editor settings across all 16 module paths.
- Public paths read with the matching institute Origin; public settings with visible enabled content returned the active institute marker.
- Body `instituteId`, query `instituteId`, `x-institute-id`, and foreign domain JWT cannot override trusted context.
- Every module mutation route rejects missing, invalid, wrong-institute, expired and non-admin tokens; suspended account/institute are denied.
- Malformed/missing domain context and unknown domain are denied.
- Institute A's foreign Category and Course selections return 400; same-institute Category/Course selections succeed.
- Institute B image uploads and retrieves under B; retrieval under A returns 404; foreign banner slide deletion under A returns 404; B's image remains available.
- A's Certificate Section rejects B's image version; A's Category Highlights rejects B's image version and leaves its settings unchanged; B's image remains available.

Test source anchors: `backend/test/websiteEditorIsolation.integration.test.js:180-227` exercises module reads/updates; `229-254` covers tokens and account/institute availability; `257-274` covers spoofing/domain cases; `276-293` covers Category/Course references; `295-355` covers image access, banner deletion and foreign image references.

## Other checks run

- `npm run test:student-portal-isolation`: **11 passed, 0 failed** (existing tenant suite; separate isolated DB).
- Frontend `npm run build`: **PASS**; Vite completed with an advisory for a bundle over 500 kB.
- Frontend `npm run lint`: **PASS**, exit 0; pre-existing warnings output.
- Backend `npm run lint`: **BLOCKED** because ESLint 9 found no `eslint.config.js`.
- `node --check` changed controller and test file: **PASS**.
- `npm run audit:website-editor-ownership`: **PASS**, read-only on generated Website Editor test database; index/count results in `WEBSITE_EDITOR_DATABASE_OWNERSHIP_AUDIT.md`.
- `git diff --check`: **PASS**.

## Coverage still needed

The suite exercises own GET/PUT and cross-domain/admin denial on each module but does not exercise each image-backed module's entire upload, replacement and cleanup path. Add explicit same/foreign image version assertions for Study Resources, Partners, Placement Stories, Our Team and Testimonials. Also test any module-specific public response that returned intentionally hidden/null content in the default fixtures with populated visible content, and preserve its response shape.

The real shared `education_management_system` database was not accessed; no production results are implied. The duplicate-key UI error could not be reproduced or traced to a route/index. Keep final system status **PARTIAL** pending those checks.

## Phase 6.2B execution update

At local HEAD `be1918660dccd173390e23ed038df923b6056de6`, the completed HTTP suite passed **16 tests, 0 failed** against `ems_website_editor_security_test_1796545955140_889ea249`. It now tests per-module uploads, own and foreign image retrieval, own references and replacement, rejected foreign replacement with unchanged A/B settings, public domain output, and reference removal for Category Highlights, Study Resources, Certificate Section, Partners, Placement Stories, Our Team, and Testimonials. Banner tests include upload, own replacement, reorder, invalid foreign-key reorder, failed upload with unchanged settings, foreign slide deletion, public output, and eligible cleanup. The shared-image route is exercised through each institute's domain context.

Some operations are not supported by the actual API: Banner accepts uploaded bytes and an optional slide key, not a submitted image version; the other image-backed modules expose no standalone image DELETE route. Those cases are covered through supported route behavior and documented as not applicable, rather than by adding new endpoints. Removing a reference in modules without cleanup leaves the image row for review; Banner/Category cleanup occurs only when no same-institute section still references that version.

Other regression additions verify public Trending Courses do not mix A/B courses or Batch statuses, and Contact/Footer return the current institute's InstituteSettings values. Existing body/query/header spoof and authentication checks still pass. Student Portal remains **11/11**. GitHub remote check is BLOCKED by the connection failure; local `main` and cached `origin/main` both resolve to the task's previously verified commit. Shared database snapshot/index audit remains BLOCKED. The duplicate-key message remains UNRESOLVED.
