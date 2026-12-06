# Website Editor Two-Institute Regression Plan

Status: test plan only. No Website Editor integration test was run during Phase 6.1. Use a dedicated local test database with strict URI/name guardrails; do not connect to production/shared live data. Preserve existing API response structures and business behavior.

## Fixture

- Create Institute A and Institute B with separate registered test domains and active status.
- Create one admin per institute and signed access tokens bound to each `instituteId`; also create a non-admin user.
- Create distinct settings for all 16 modules, with intentionally distinguishable labels/content.
- Create separate Course and Category rows; select A references only in A and B references only in B.
- Upload separate valid images per institute and retain each image version/slide key.
- Include fixture-only records with absent/null instituteId only in an isolated disposable test database to prove they are not treated as either tenant's records.

## Common assertions for each relevant route

1. Correct-domain/correct-admin request succeeds with the existing status code, response envelope and module content.
2. Other institute's own domain/admin sees only its own distinct settings/content.
3. A token used against B domain and B token against A domain return the existing institute-session mismatch denial.
4. Wrong-role, missing-token, invalid-token, missing domain, unknown domain and malformed local institute context are denied with current contract.
5. Body/query `instituteId` set to the foreign tenant, own tenant, null and malformed value never changes trusted tenant selection.
6. URL substitution (foreign settings ID where endpoint accepts one; otherwise slide key, image version, course/category ID or embedded item key) cannot retrieve/change/delete foreign data.
7. Failed requests leave both tenants' records and image bytes unchanged.
8. Repeat public read paths with A and B host context; verify output and all referenced image URLs remain tenant-local.

## Module-specific tests

| Module | Same-tenant tests | Foreign/substitution tests |
|---|---|---|
| Header | public/admin GET, admin PUT | spoof instituteId, cross-domain JWT, ensure other header unchanged |
| Menu | public/admin GET, PUT nested menu and submenu | substitute body tenant ID and embedded item key; no impact on foreign menu |
| Banner | public/admin GET, upload, replace, reorder, delete, retrieve image | foreign slide key/version, foreign image URL on each domain, cross-domain delete, spoofed body/query tenant |
| Category Highlights | GET/PUT, upload icon, remove item | foreign image version, foreign nested item key, image deletion stays tenant-bound |
| Course Categories | GET/PUT and public rendering | submit foreign Category ID, mixed A/B IDs, spoof tenant; reject foreign reference |
| Trending Courses | GET/PUT and public rendering | submit foreign Course IDs and Batch-related IDs; reject foreign reference |
| Study Resources | GET/PUT, image upload and render | foreign image version, item key substitution, ensure no foreign bytes/content |
| Certificate Section | GET/PUT, image upload and public image render | foreign image version and spoof tenant; no cross-domain image read |
| Partners | GET/PUT, logo upload/render | foreign image version/logo entry and body tenant spoof |
| Placement Stories | GET/PUT, image upload/render | foreign image version/story key and body tenant spoof |
| Our Team | GET/PUT, image upload/render | foreign image version/member key and body tenant spoof |
| Free Videos | GET/PUT/public render | foreign embedded item key and body/query tenant spoof |
| Careers | GET/PUT/public render | foreign job key/ID substitution and body/query tenant spoof |
| Testimonials | GET/PUT, portrait upload/render | foreign image version/testimonial key, body tenant spoof |
| Contact Us | public/admin GET, update, public contact payload | spoof tenant and request on opposite domain; verify institute/course details stay local |
| Footer | public/admin GET, update nested links | foreign embedded link keys and body/query tenant spoof |

## Cross-cutting checks

- Assert route middleware order for all public and admin routes and test actual requests (not just route declarations).
- Test response contracts for success, not-found, validation failure, forbidden and unauthorized paths.
- Assert public image endpoint checks both `req.institute.instituteId` and supplied image version.
- Assert every `Website*Settings` unique index is `{instituteId, key}` in the test database. Inspect `WebsiteBannerImage` index behavior separately; do not change global unique index until migration/compatibility review.
- Verify upload middleware limits and reject unsupported/mismatched image bytes without leaving image documents.
- Verify every update/delete failure preserves other institute data and image bytes.
- Include a read-only database audit query/script and assert counts for total and null/missing instituteId for all Website Editor collections. Report unverified ownership separately; do not update rows.

## Execution recording

For each test record: exact route/method, request host, token tenant/role, payload and substituted IDs, expected status, actual status/body shape, database before/after assertion, and result PASS/FAIL/BLOCKED. A source-only assertion is not runtime PASS evidence. Run only against a local/dedicated test database after confirming the test URI guard rejects all other databases.
