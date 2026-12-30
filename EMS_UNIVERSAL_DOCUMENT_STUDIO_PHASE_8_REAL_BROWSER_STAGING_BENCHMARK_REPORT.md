# EMS Universal Document Studio — Phase 8 Real-Browser & Staging Benchmark Report

**Date:** 2026-12-30  
**Audit Type:** Read-Only Real-Browser & Staging Performance Benchmark  
**Status:** **BLOCKED** (Real-browser Chrome DevTools connection failed because Chrome remote debugging is not enabled; no Playwright/Puppeteer is installed in the repo; no approved staging URL or non-production test session was provided. Per mandatory safety rules, **zero** measurements were invented, **zero** packages were installed, and **zero** application files were modified.)

---

## 1. Executive Summary

This read-only Phase 8 check verified the current Git commit, cumulative Phase 2–5 source diff, local service availability, browser binaries, and DevTools connectivity:

- **Live local services detected:** Frontend (`localhost:5173`), Backend (`localhost:5000`), and MongoDB (`127.0.0.1:27017`) are listening.
- **Real-browser automation blocker:**
  - No `playwright`, `puppeteer`, `selenium`, or `cypress` package is installed in root, `frontend/`, or `backend/`.
  - The Chrome DevTools browser subagent failed to attach to Chrome:
    > `Could not find DevToolsActivePort for chrome at C:\Users\hp\AppData\Local\Google\Chrome\User Data\DevToolsActivePort` (`ENOENT`).
- **Staging access blocker:** No approved staging URL or authorized non-production test institute session was provided. Production was **not** accessed.
- **Phase 9 Recommendation:** **`INCONCLUSIVE — more representative measurements required.`** Do **not** revert or reorder Phase 5's `prepare → preload` flow based solely on local loopback variation.

---

## 2. Exact GitHub & Local Commit IDs

| Reference | Commit Hash | Status |
|---|---|---|
| **Local `main` HEAD** | `b4b2eab5857361105f572c71785e9d63c155751e` | `phase 7 Document studio optimijation compartion phase 4 with phase 5` |
| **GitHub `origin/main`** | `b4b2eab5857361105f572c71785e9d63c155751e` | Exact match with local HEAD |
| **Original Baseline** | `533872f871b2efebf9fd59d418d6cc4bf6384472` | Cumulative diff verified: **15 files, +326 / -73 lines** (`-- ':!*.md'`) |
| **Working Tree Before Phase 8** | Clean | No modified or untracked files |

---

## 3. Browser, OS, Environment & Tool Availability

| Item | Observed Value |
|---|---|
| OS | Windows |
| Google Chrome | `159.0.8154.113` (installed; remote debugging **disabled** / `DevToolsActivePort` missing) |
| Microsoft Edge | `159.0.4402.78` (installed) |
| Local Frontend Dev Server | Listening on `::1:5173` |
| Local Backend API Server | Listening on `:::5000` |
| Local MongoDB | Listening on `127.0.0.1:27017` |
| Repo Browser Automation Packages | **None** (`playwright`, `puppeteer`, `selenium`, `cypress` absent) |
| Approved Staging Environment | **Not provided / not accessible** |
| Production Environment | **Not accessed** (per mandatory safety rules) |

---

## 4. Verified Current Implementation (Code Check vs Prior Reports)

Cumulative diff `git diff --stat 533872f HEAD -- ':!*.md'` confirms all reported Phase 2, 4, and 5 optimizations are present in `HEAD`:

- **Phase 2:**
  - `documentIssuanceOrchestrator.js`: skips redundant `GET /pdf` after confirmed `Issued` + `Stored` upload (all 5 types).
  - 4 non-certificate `*PdfDownloader.js`: `Promise.allSettled([getDesigns, loadPreviewData])`.
  - `certificateQr.controller.js`: removed duplicate `designSnapshot.layout`.
  - `documentIssuance.service.js`, `documentVerification.service.js`, `documentIssuance.controller.js`: server-side reuse of verified `DocumentVerification` ID on HTTP 200 reuse.
- **Phase 4:**
  - `certificateCanvasUtils.js`, `certificatePdfDownloader.js`: reuses backend `officialVerification.qrDataUrl`, bounded-concurrent image preloading (`MAX_CONCURRENT_IMAGE_LOADS = 6`), native `structuredClone` in `normalizeFabricJSON`.
  - `documentPreviewRenderer.js`, `officialDesignHelper.js`, `certificatePdfDownloader.js`: `retina: false` on offscreen PDF-export canvases.
- **Phase 5:**
  - `documentIssuance.service.js`: backend fail-fast `!context.hasVisibleQrPlaceholder` HTTP 409 guard before creating any `Pending` issuance.
  - `documentIssuanceOrchestrator.js`: reuse-first `POST /prepare` before `prepareOfficialContext()` (`prepare → preload` on first-time; `prepare → getPdf` with `preload` skipped on repeat).

---

## 5. Benchmark Results (All Five Document Types)

Because Chrome DevTools could not connect and no staging URL/test session was available, **no real-browser or staging timings were captured**.

| Document Type | First-Time (Browser) | Repeat (Browser) | API Sequence (Browser) | Rendering / jsPDF / Upload | PDF Correctness / QR |
|---|---|---|---|---|---|
| **Admission Form** | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT TESTED` (in browser) |
| **Certificate** | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT TESTED` (in browser) |
| **Student ID Card** | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT TESTED` (in browser) |
| **Payment Receipt** | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT TESTED` (in browser) |
| **Hall Ticket** | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `NOT TESTED` (in browser) |

*Prior Phase 6/7 local Node loopback measurements are **not** substituted here as browser or staging benchmarks.*

---

## 6. Comparison With Phase 6 & Phase 7 Findings

- **Phase 6 (local Node HTTP + MongoDB, `n = 10`):** Phase 5 (`d25e3ae`) beat original baseline (`533872f`) on all 10/10 scenarios (**+16.0%** first-time aggregate, **+24.7%** repeat aggregate, **3.83 MB** redundant first-time download bytes eliminated).
- **Phase 7 (local Node HTTP + MongoDB, Phase 4 vs Phase 5, `n = 10`):** Phase 5 decisively beat Phase 4 on repeat downloads (**+31.0%** aggregate, `preload` completely skipped, API calls `4/3 → 2`). First-time generation only swapped `preload → prepare` to `prepare → preload` (identical API count; loopback variance noisy).
- **Environment difference:** None of those prior runs captured real browser Fabric/`jsPDF` rendering, real user-device CPU, or real Render/MongoDB Atlas WAN latency.

---

## 7. Phase 9 Decision Analysis

- **Question:** Does Phase 5's `prepare → preload` ordering cause a real, measurable first-time user-perceived delay?
- **Answer:** **NOT MEASURED in real browser / staging.**
- **Recommendation:** **`INCONCLUSIVE — more representative measurements required.`**
  - Do **not** revert Phase 5 (its repeat-download improvement is real and verified).
  - Do **not** start Phase 9 coding changes based solely on local loopback noise.

### Exact Steps Required to Unblock Real-Browser Benchmarking (No Code Changes Needed)
1. Open Google Chrome and enable remote debugging at `chrome://inspect/#remote-debugging` (so `DevToolsActivePort` is created).
2. Sign in manually to an **approved non-production test institute** on `http://localhost:5173` (or an approved staging URL) containing 1 test record per document type.
3. Re-run Phase 8 read-only timing capture with the Chrome DevTools browser subagent (or capture anonymized DevTools Network + Performance timings directly).

---

## 8. Safety & Integrity Confirmation

- Application source code modified: **No**
- CSS / UI / API / DB schema / config modified: **No**
- Packages installed: **No**
- Database records created/modified: **No**
- Secrets/tokens/credentials requested or exposed: **No**
- Git history modified (commit/push/merge/reset/stash/checkout): **No**
- New deliverable created: `EMS_UNIVERSAL_DOCUMENT_STUDIO_PHASE_8_REAL_BROWSER_STAGING_BENCHMARK_REPORT.md`

**Final Phase 8 Status: `BLOCKED`** — Stopped as instructed; Phase 9 not implemented.
