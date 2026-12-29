# EMS Phase 6 — Complete UI Regression Audit

## 1. Git Baseline & Scope

| Reference | Commit SHA | Notes |
| --- | --- | --- |
| Pre-Phase-6 Baseline | `97f03ce3f3bf6812cb77cac2ed3b81d95b43f216` | Phase 5 Frontend Optimization (static route imports, single global CSS bundle) |
| Phase 6 Commit | `8640ed1a0bf719824a50a82e6e24c488be1cbfdd` | Phase 6 Frontend Optimization (`React.lazy()`, route-level code splitting, `ems-shared-route-dependencies.css`) |
| Latest GitHub Main | `cfda71875e0e9c9d0145d01d0836226e29b71ed4` | Includes Alert Notice Management CSS fix (`AlertNoticeManagement.css` / `.jsx`) |

Only **5 files** in `frontend/` changed between `97f03ce3f3bf6812cb77cac2ed3b81d95b43f216` and `cfda71875e0e9c9d0145d01d0836226e29b71ed4`:

- `frontend/src/App.jsx` (115 lazy route imports)
- `frontend/src/main.jsx` (added `import "./styles/ems-shared-route-dependencies.css"`)
- `frontend/src/pages/admin/alertNotices/AlertNoticeManagement.css`
- `frontend/src/pages/admin/alertNotices/AlertNoticeManagement.jsx`
- `frontend/src/styles/ems-shared-route-dependencies.css` (23 centralized shared stylesheets)

## 2. Frontend Inventory Audited

| Metric | Count |
| --- | --- |
| Total source files in `frontend/src/` | 515 |
| JS/JSX files | 372 |
| CSS files (pre-fix) | 143 |
| CSS files (post-fix) | 144 |
| Global CSS files loaded via `main.jsx` | 36 |
| Reachable CSS files across all routes | 136 (pre-fix) / 137 (post-fix) |
| `React.lazy()` route entries in `App.jsx` | 115 |
| Shared CSS imports in `ems-shared-route-dependencies.css` | 23 |

Audit covered Admin Portal, Student Portal, Staff Portal, Platform/Super Admin, Authentication pages, Public website pages, Website Editor, Document Studio, Reports, shared components, layouts, modals/drawers, and reusable tables/forms.

## 3. Confirmed UI/CSS Regressions Found

### R1. Student Live Classes Detail Modal & Controls (Confirmed — High)
- **Affected Module**: Student Portal → Live Classes (`frontend/src/pages/student/StudentLiveClasses.jsx`)
- **Root Cause**:
  - `StudentLiveClasses.jsx` renders modal markup with `.lc-backdrop`, `.lc-modal`, `.lc-modal-head`, `.lc-close`, `.lc-modal-body`, `.lc-detail-grid`, `.lc-detail-item`, `.is-full`, `.lc-modal-foot`, `.lc-btn`, and `.lc-primary`.
  - In `LiveClassDrawer.css` and `LiveClassFormModal.css` (loaded via `ems-shared-route-dependencies.css`), `.lc-modal`, `.lc-modal-head`, `.lc-close`, `.lc-modal-body`, `.lc-modal-foot`, `.lc-btn`, and `.lc-primary` are **strictly scoped to `.lc-form-modal-root`**, which the Student modal does not have.
  - Additionally, base rules for `.lc-detail-grid`, `.lc-detail-item`, `.lc-detail-item.is-full`, `.lc-filter-control`, `.lc-filter-search`, `.lc-platform-pill`, and `.lc-status` (`.is-draft`, `.is-scheduled`, `.is-live`, `.is-completed`, `.is-cancelled`) had been removed from `frontend/src/styles/LiveClasses.css` during the earlier Live Classes CSS separation (`f42124e` / `46e9c03`).
- **Original CSS Dependency**: `f42124e^:frontend/src/styles/LiveClasses.css`
- **Current CSS Dependency**: `styles/LiveClasses.css` + `pages/student/StudentLiveClasses.css` + `ems-shared-route-dependencies.css` (`LiveClassDrawer.css`, `LiveClassFormModal.css`)
- **Required Correction**: Add Student-specific root class `.slc-detail-modal-root` to the modal backdrop in `StudentLiveClasses.jsx` and add exact historical modal, detail-grid, filter, status badge, and platform pill rules scoped under `.slc-detail-modal-root` and `.slc-page` in `StudentLiveClasses.css`. Do not modify `LiveClassDrawer.css` or `LiveClassFormModal.css`.

### R2. Cancel Live Class Modal (Confirmed — High)
- **Affected Module**: Admin Live Classes (`LiveClasses.jsx`) and Staff Live Classes (`StaffLiveClasses.jsx`) via `frontend/src/pages/admin/liveClasses/CancelLiveClassModal.jsx`
- **Root Cause**: `CancelLiveClassModal.jsx` uses `.lc-backdrop`, `.lc-modal.lc-modal-sm`, `.lc-modal-head`, `.lc-close`, `.lc-modal-body`, `.lc-error-box`, `.lc-field`, `.lc-modal-foot`, `.lc-btn`, and `.lc-danger` without `.lc-form-modal-root`. None of those rules matched the modal DOM.
- **Original CSS Dependency**: `f42124e^:frontend/src/styles/LiveClasses.css`
- **Current CSS Dependency**: None for modal layout/backdrop/danger button (only `.lc-form-modal-root` scoped selectors existed).
- **Required Correction**: Add `.lc-cancel-modal-root` root class to `CancelLiveClassModal.jsx` and create/import `CancelLiveClassModal.css` with exact historical modal styles scoped to `.lc-cancel-modal-root`.

### R3. Admin & Staff Live Classes Standalone Controls (Confirmed — Medium)
- **Affected Module**: Admin `LiveClasses.jsx` and Staff `StaffLiveClasses.jsx`
- **Root Cause**: Both pages render `.lc-btn`, `.lc-btn.lc-primary`, `.lc-filter-control`, `.lc-filter-control.lc-filter-search`, `.lc-status` (and status modifiers), and `.lc-platform-pill` outside `.lc-form-modal-root`, where no CSS rule existed.
- **Original CSS Dependency**: `f42124e^:frontend/src/styles/LiveClasses.css`
- **Current CSS Dependency**: `styles/LiveClasses.css` (missing these base selectors)
- **Required Correction**: Restore exact historical base definitions for `.lc-filter-control`, `.lc-filter-search`, `.lc-btn`, `.lc-btn.lc-primary`, `.lc-btn.lc-danger`, `.lc-status` (+ variants), and `.lc-platform-pill` in `frontend/src/styles/LiveClasses.css`.

### R4. Platform Institutes Provisioning Spinner (Confirmed — Low, Phase 6 Code-Splitting Regression)
- **Affected Module**: Platform/Super Admin → Institutes (`frontend/src/pages/platform/PlatformInstitutes.jsx:648`)
- **Root Cause**: Uses `<FiRefreshCw className="spin" />`. The `.spin` selector is only defined in `frontend/src/styles/PracticeAttempts.css` (a lazy-loaded route stylesheet). Before Phase 6 it was available globally; after Phase 6 direct navigation to `/platform/institutes` lacks the animation.
- **Original CSS Dependency**: `styles/PracticeAttempts.css` (loaded globally pre-Phase-6)
- **Current CSS Dependency**: `styles/platform/platform.css` (defines `.platform-spinner` and `@keyframes platform-spin`, not `.spin`)
- **Required Correction**: Add `.platform-institute-table .spin { animation: platform-spin 0.9s linear infinite; }` to `frontend/src/styles/platform/platform.css`.

### R5. Already Resolved in Latest Main (`cfda718`)
- **Affected Module**: Admin → Alert Notice (`AlertNoticeManagement.jsx` / `AlertNoticeManagement.css`)
- **Root Cause**: Previously used raw HTML `class="sf-course-thumbnail"` (cross-route dependency). Fixed in `cfda718` with locally scoped `.alert-notice-page .alert-notice-thumbnail` and `.alert-notice-thumbnail-image`.

## 4. Non-Regressions Verified (False Positives Investigated)

- **Public pages (`PublicCoursesPage.jsx`, `CourseDetailsPage.jsx`, `PublicDocumentVerificationPage.jsx`)**: Static analysis flagged `.we-reference-header` as only present in `WebsiteEditor.css`. Inspection confirmed `WebsiteHeaderSection.css` (imported directly by `WebsiteHeaderSection.jsx`) already contains the exact extracted `.we-shared-header` rules used on the same root element. No change required.
- **`ems-shared-route-dependencies.css` (23 imports)**: All 23 stylesheets resolve cleanly.

## 5. Pre-Existing Non-Phase-6 Findings (Not Modified)

- 4 pre-existing unreferenced CSS files: `styles/ExamResultReview.css`, `styles/ExamResults.css`, `styles/ExamReview.css`, `styles/QuestionBank.css` (preserved; never deleted).
- 4 pre-existing relative import references flagged by static scan in `components/students/StudentTable.jsx` (`../../../services/receiptService`) and `pages/admin/notifications/NotificationBell.jsx` (`../../styles/NotificationBell.css`, `../../services/notificationService`). Not introduced by Phase 6; left untouched per scope.
- Raw HTML `class=` attributes exist in several pre-existing JSX files (unchanged from `97f03ce`). Left untouched per scope (no unrelated rewrites).
