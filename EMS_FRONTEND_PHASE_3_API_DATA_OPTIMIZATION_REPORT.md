# EMS Frontend Phase 3 — API Calls & Frontend Data Optimization Report

## 1. Exact Repository, Branch, and Baseline Commit

| Item | Value |
|---|---|
| Repository | `https://github.com/aman5j/education-management-system-project` |
| Branch | `main` |
| Local `HEAD` Commit SHA | `00641c26461293a883a74cd9a030990c0c816065` |
| Remote `origin/refs/heads/main` SHA | `00641c26461293a883a74cd9a030990c0c816065` |
| Baseline Commit Subject | `Phase 2 Frontend Optimijation commit done` |
| Local vs. GitHub `main` | Exact match |

---

## 2. Initial and Final Working-Tree Status

- **Initial status:** Clean working tree (`git status --short` returned empty).
- **Final status:** Only Phase 3 scoped JavaScript files, unit tests, and this report:
  - Modified:
    - `frontend/src/services/instituteSettingsService.js`
    - `frontend/src/services/dashboardService.js`
    - `frontend/src/pages/admin/Dashboard.jsx`
  - Created:
    - `frontend/src/services/publicBrandingCache.js`
    - `frontend/test/publicBrandingCache.test.mjs`
    - `EMS_FRONTEND_PHASE_3_API_DATA_OPTIMIZATION_REPORT.md`

---

## 3. Exact Files Inspected

- `frontend/src/services/instituteSettingsService.js`
- `frontend/src/services/dashboardService.js`
- `frontend/src/services/authSessionEpoch.js`
- `frontend/src/services/api.js` (verified `ERR_CANCELED` / `axios.isCancel` toast suppression)
- `frontend/src/pages/admin/Dashboard.jsx`
- `frontend/src/components/dashboard/DashboardStudentSearch.jsx` (preserved from Phase 2)
- `frontend/src/components/dashboard/DashboardHeroClock.jsx` (preserved from Phase 2)
- `frontend/src/pages/student/StudentDashboard.jsx` (preserved from Phase 2)
- `frontend/src/pages/staff/StaffDashboard.jsx` (preserved from Phase 2)
- `frontend/test/documentVerificationService.test.mjs` (test convention reference)
- All 12 `getPublicBranding` references across `frontend/src/`

---

## 4. Exact Files Modified and Created

| File | Action | Purpose |
|---|---|---|
| `frontend/src/services/publicBrandingCache.js` | Created | Zero-dependency helper implementing TTL cache, in-flight Promise deduplication, normalized `origin:epoch-N` scoping, defensive cloning, failure non-caching, and generation-guarded invalidation. |
| `frontend/src/services/instituteSettingsService.js` | Modified | Wired `getPublicBranding()` through `createPublicBrandingCache` using the exact same `origin:epoch-N` scope key and clearing it inside `clearSettingsCache()` alongside `settingsCache` and `inFlightSettings`. |
| `frontend/src/services/dashboardService.js` | Modified | Added optional `{ signal } = {}` parameter to `getSummary`, `getRecentAdmissions`, `getFeeSummary`, `getPendingActions`, and `getOverview`. |
| `frontend/src/pages/admin/Dashboard.jsx` | Modified | Added `abortControllerRef` to abort superseded/in-flight dashboard fetches on rapid manual refresh and component unmount, preserving `requestIdRef` and `Promise.allSettled`. |
| `frontend/test/publicBrandingCache.test.mjs` | Created | 7 focused unit tests verifying TTL caching, in-flight dedup, failure retry, origin/epoch tenant isolation, key normalization, invalidation generation guard, and defensive cloning. |

---

## 5. Public Branding Caching and Deduplication Implementation

Previously, `instituteSettingsService.getPublicBranding()` performed an uncached `api.get("/institute-settings/public-branding", { silent: true })` on every call across 11 consumer call sites (`TenantHostGuard.jsx`, `Sidebar.jsx`, `StudentLayout.jsx`, `Login.jsx`, `WebsitePage.jsx`, `PublicCoursesPage.jsx`, `CourseDetailsPage.jsx`, `WebsitePolicyPage.jsx`, `PublicDocumentVerificationPage.jsx`, `WebsitePolicyPreviewModal.jsx`, `downloadAdmissionForm.js`, `downloadAdmissionIdCard.js`).

Now:
1. `getPublicBranding()` keeps the **exact same signature and return shape** (`Promise<branding>` defaulting to `{ logoUrl: "" }`).
2. Concurrent calls with the same scope key share a **single in-flight Promise**.
3. Successful responses are cached for `60 * 1000` ms (`PUBLIC_BRANDING_CACHE_TTL_MS`).
4. Failed requests (both async rejections and synchronous throws) are **never cached** and their in-flight entry is removed in `finally`, so subsequent attempts retry cleanly.
5. All returned values are defensively cloned (`structuredClone` with JSON fallback) so caller mutations cannot poison the cache.
6. The fetcher is invoked synchronously inside the Promise executor (matching `getSettings()`), eliminating an unnecessary microtask delay.

---

## 6. Cache Key, TTL, and Invalidation Strategy

- **Cache Key:** `${origin.trim().toLowerCase()}:epoch-${authSessionEpoch}` (via `buildScopeKey` and `getAuthSessionEpoch()`).
  - Separates different tenant hostnames, custom domains, subdomains, and ports.
  - Separates auth session epochs (login, logout, access-token change via `bumpAuthSessionEpoch()`).
- **TTL:** `60,000` ms (`PUBLIC_BRANDING_CACHE_TTL_MS`), matching the existing `SETTINGS_CACHE_TTL_MS`.
- **Invalidation:** `publicBrandingCache.clear()` is called inside `clearSettingsCache()`, which is automatically triggered on:
  - `instituteSettingsService.updateSettings()`
  - `instituteSettingsService.uploadLogo()`
  - `instituteSettingsService.uploadAsset()`
  - `instituteSettingsService.invalidateCache()`
  - Cross-tab `BroadcastChannel("ems-institute-settings-cache")` `invalidate` messages
  - `ems:session-logout` and `ems:session-expired` window events
- **Generation Guard:** A `generation` counter is incremented on every `clear()`. If an in-flight request resolves after `clear()`, it still returns its value to the caller that awaited it, **but does not repopulate the cache** with stale data.

---

## 7. Admin Dashboard API/Data-Flow Decisions

- **Intentionally NOT cached:** Financial, fee collection, student, admission, pending action, notification, and overview metrics returned by `/dashboard/summary`, `/dashboard/recent-admissions`, `/dashboard/fee-summary`, `/dashboard/pending-actions`, and `/dashboard/overview`. Caching these risks displaying stale financial or operational data.
- **Intentionally NOT consolidated:** Merging the 5 endpoints into a single backend endpoint would require backend modifications (out of scope) and would alter independent partial-failure handling via `Promise.allSettled`.
- **Manual refresh preserved:** Clicking Refresh always hits the backend for fresh data.
- **Added cancellation:** Overlapping refreshes or unmount during initial load now abort obsolete GET requests via `AbortController`.

---

## 8. Request Cancellation and Stale-Response Protection

- **`dashboardService.js`:** `getSummary`, `getRecentAdmissions`, `getFeeSummary`, `getPendingActions`, and `getOverview` now accept an optional `{ signal } = {}` option and pass it directly to Axios. Existing callers without arguments continue to work identically.
- **`Dashboard.jsx`:**
  - Creates a fresh `AbortController` per `loadDashboard()` call and aborts any previous controller in `abortControllerRef`.
  - Aborts on component unmount alongside incrementing `requestIdRef.current`.
  - Checks `requestId !== requestIdRef.current || controller.signal.aborted` before updating any state.
  - Global error toasts are already suppressed for `ERR_CANCELED` and `axios.isCancel(error)` in `frontend/src/services/api.js`.
- **`DashboardStudentSearch.jsx` (Phase 2):** Preserved untouched — already implements 300ms debounce, `AbortController`, `cancelled` flag, `ERR_CANCELED`/`CanceledError` suppression, `Escape`/`Enter` handling, and outside-click cleanup.
- **`StudentDashboard.jsx` (Phase 2):** Preserved untouched — consolidated `/student-portal/dashboard` call with `requestIdRef` stale-response protection and `pendingAssignments` memoization remain intact.

---

## 9. Tenant/Session Isolation Safeguards

- Cache keys include the normalized `window.location.origin` (scheme + hostname + port) **and** `getAuthSessionEpoch()`.
- Different institute domains/subdomains can never share cached branding.
- Login, logout, token rotation, or cross-tab logout automatically clear the cache and bump the auth session epoch.
- No frontend `instituteId` is sent or trusted in any request.
- No backend files were modified.

---

## 10. API Contract and Authentication Preservation

- Zero API endpoint paths changed.
- Zero request payloads or query parameters changed.
- Zero response structures changed.
- Zero Axios auth headers, interceptors, or token refresh flows changed.
- `getPublicBranding()` signature and default `{ logoUrl: "" }` return shape preserved.

---

## 11. Test and Lint Results Before and After

| Check | Phase 2 Baseline | Phase 3 After |
|---|---|---|
| `node --check` (3 service `.js` files) | N/A | Exit 0 |
| `node --test test/*.test.mjs` | `29/29` passed, `0` failed | **`36/36` passed, `0` failed** (`+7` new `publicBrandingCache` tests) |
| Targeted `oxlint` (dashboard + service files) | `0` errors, `2` warnings | `0` errors, `2` warnings (12 files) |
| Full `npm run lint` (`oxlint`) | `0` errors, `299` warnings | `0` errors, `299` warnings (380 files) |

*(Note: During development, the new unit tests caught a microtask deferral issue where `Promise.resolve().then(() => fetcher())` delayed starting `fetcher()`. Fixed immediately to invoke `fetcher()` synchronously inside the Promise executor, and all 36 tests passed.)*

---

## 12. Build and Browser Verification Status

- **Production build (`vite build`):** **NOT RUN** — existing gitignored `frontend/dist/` directory was preserved untouched per safety rules.
- **Browser verification:** **NOT PERFORMED** in this session.
- **Backend changes verified:** `0` backend files modified.

---

## 13. Deferred Findings and Remaining Risks

- **Deferred to Phase 4 (Bundle, Routes & Assets):** `React.lazy()` + `<Suspense>` route splitting (after Phase 5 `Auth.css` extraction prerequisite), `vite.config.js` `manualChunks`, static PNG asset optimization, catch-all routes.
- **Deferred to Phase 5 (CSS Architecture):** Shared `Auth.css` UI class relocation and `platform.css` import scoping.
- **Deferred to Phase 6 (Production Verification):** Clean production build, bundle-size measurements, Lighthouse/DevTools network waterfall verification, and full browser regression QA.

---

## 14. Explicit CSS Protection Verification

**NO CSS CHANGES — ALL EXISTING CSS PRESERVED.**

Verified via `git status --short`: zero `.css` files were modified, created, deleted, renamed, or moved. No CSS imports, import orders, selectors, declarations, class names, responsive rules, media queries, animations, or inline styles were modified.

---

*Phase 3 is complete. Stopping here — awaiting user review and explicit approval before proceeding to Frontend Phase 4.*
