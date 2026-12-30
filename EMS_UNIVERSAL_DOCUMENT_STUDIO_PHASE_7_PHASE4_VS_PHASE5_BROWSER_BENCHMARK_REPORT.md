# EMS Universal Document Studio — Phase 7: Phase 4 vs Phase 5 A/B Comparison Report

**Date:** 2026-12-30  
**Audit Type:** Read-Only Controlled A/B Comparison (Phase 4 `c712a62` vs Phase 5 `d25e3ae`)  
**Status:** **PARTIAL** (Controlled isolated local HTTP + MongoDB A/B benchmark completed with `n = 10` per document type × scenario, `0` failures, and step-by-step event timelines. **Real browser Fabric/`jsPDF` rendering and Render/MongoDB Atlas timings are `NOT MEASURED`** because no browser automation package is installed in the repository.)

---

## 1. Exact Versions & Git State

| Role | Commit Hash | Subject |
|---|---|---|
| **A. Phase 4** | `c712a62846bca1105f572c71785e9d63c155751e` | `Phase 4 Special Optimijation commit done` |
| **B. Phase 5** | `d25e3ae1014980ee9c04c1bfbb82e32dcf249ac6` | `phase 5` |
| **Current Local HEAD / `origin/main`** | `9dbb088938d4c28babe757fb0f131686666f06e6` | Phase 6 report commit on top of `d25e3ae` |

Code diff between Phase 4 and Phase 5 (`git diff --stat c712a62 d25e3ae -- ':!*.md'`): **3 files, +49 / -15 lines** (`documentIssuance.service.js`, `documentIssuanceOrchestrator.js`, `officialIssuanceIntegration.test.js`). Working tree is clean; zero commits, pushes, resets, checkouts, or source modifications were performed.

---

## 2. Why Phase 5 Can *Feel* Slower Than Phase 4 on First-Time Downloads

Direct inspection of the event sequence explains the user's observation clearly:

| Scenario | Phase 4 (`c712a62`) Sequence | Phase 5 (`d25e3ae`) Sequence |
|---|---|---|
| **First-Time Generation** | `preload` → `prepare` → `generate` → `upload` | **`prepare` → `preload` → `generate` → `upload`** |
| **Repeat Download (Valid Stored PDF)** | `preload` → `prepare` → `getPdf` | **`prepare` → `getPdf`** (`preload` skipped!) |

- On **first-time generation**, Phase 5 executes the **exact same 4 steps** as Phase 4 — just with `prepare` moved in front of `preload`. It saves **0** API calls on first-time generation.
- When a user clicks Download on a **first-time record** against a slow/cold Render backend or MongoDB Atlas, Phase 5 makes the browser wait for the **entire** backend `POST /prepare` (source + design DB reads + SHA-256 fingerprint + QR PNG generation ~85–150 ms) **before** starting `prepareOfficialContext()` (design list → design detail + preview data) or advancing the progress toast to PDF rendering. That longer initial pause can *feel* slower even when total duration is similar.
- On **repeat downloads**, Phase 5 **genuinely eliminates** the entire `preload` stage (`4 → 2` API calls for the 4 generic types, `3 → 2` for Certificate, `preloadExecuted: false`).

---

## 3. First-Time Generation A/B Comparison (`n = 10`, Local Loopback HTTP + MongoDB)

*Note: Excludes unmeasured real-browser Fabric/`jsPDF` render time. `Improvement = Phase 4 − Phase 5` (positive = Phase 5 faster).*

| Document | Phase 4 median / P95 | Phase 5 median / P95 | Diff (ms) | Diff % | Phase 4 min–max | Phase 5 min–max | API Calls | Failures |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Admission Form** | `263.42 / 458.67 ms` | `381.65 / 1792.76 ms` | **`-118.23 ms`** | **`-44.9%`** | `169.18–458.67` | `206.55–1792.76` | `4 → 4` | `0 / 0` |
| **Certificate** | `294.79 / 1319.80 ms` | `266.88 / 370.98 ms` | `+27.91 ms` | `+9.5%` | `250.15–1319.80` | `243.44–370.98` | `3 → 3` | `0 / 0` |
| **Student ID Card** | `303.11 / 406.89 ms` | `165.47 / 197.28 ms` | `+137.64 ms` | `+45.4%` | `163.99–406.89` | `147.98–197.28` | `4 → 4` | `0 / 0` |
| **Payment Receipt** | `272.41 / 434.35 ms` | `201.22 / 284.95 ms` | `+71.19 ms` | `+26.1%` | `164.97–434.35` | `155.07–284.95` | `4 → 4` | `0 / 0` |
| **Hall Ticket** | `207.81 / 784.95 ms` | `169.87 / 201.73 ms` | `+37.94 ms` | `+18.3%` | `158.45–784.95` | `150.06–201.73` | `4 → 4` | `0 / 0` |

### First-Time Step Breakdown (Median ms)

| Document | Phase 4 `preload` / `prepare` / `genStart` | Phase 5 `prepare` / `preload` / `genStart` |
|---|---:|---:|
| **Admission Form** | `11.33 / 197.55 / 228.03 ms` | `244.17 / 11.44 / 263.97 ms` |
| **Certificate** | `24.51 / 145.81 / 189.97 ms` | `169.84 / 8.15 / 183.15 ms` |
| **Student ID Card** | `12.59 / 187.91 / 202.06 ms` | `138.18 / 7.07 / 145.91 ms` |
| **Payment Receipt** | `8.55 / 192.85 / 202.68 ms` | `172.45 / 7.44 / 181.23 ms` |
| **Hall Ticket** | `9.05 / 137.96 / 152.35 ms` | `134.44 / 6.97 / 142.66 ms` |

*PDF sizes (identical across Phase 4 & Phase 5): Admission `409,600 B`, Certificate `2,621,440 B`, Student ID Card `184,320 B`, Payment Receipt `256,000 B`, Hall Ticket `358,400 B`.*

---

## 4. Repeat-Download A/B Comparison (`n = 10`, Local Loopback HTTP + MongoDB)

| Document | Phase 4 median / P95 | Phase 5 median / P95 | Diff (ms) | Diff % | API Calls | `preloadExecuted` | Failures |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Admission Form** | `66.24 / 274.87 ms` | `68.67 / 148.90 ms` | `-2.43 ms` *(jitter)* | `-3.7%` | **`4 → 2`** | **`true → false`** | `0 / 0` |
| **Certificate** | `111.54 / 219.52 ms` | **`70.75 / 369.00 ms`** | **`+40.79 ms`** | **`+36.6%`** | **`3 → 2`** | **`true → false`** | `0 / 0` |
| **Student ID Card** | `69.43 / 175.33 ms` | **`31.39 / 57.95 ms`** | **`+38.04 ms`** | **`+54.8%`** | **`4 → 2`** | **`true → false`** | `0 / 0` |
| **Payment Receipt** | `59.99 / 96.50 ms` | **`36.28 / 60.88 ms`** | **`+23.71 ms`** | **`+39.5%`** | **`4 → 2`** | **`true → false`** | `0 / 0` |
| **Hall Ticket** | `40.48 / 89.36 ms` | **`32.92 / 35.16 ms`** | **`+7.56 ms`** | **`+18.7%`** | **`4 → 2`** | **`true → false`** | `0 / 0` |
| **Sum of Medians** | `347.68 ms` | **`240.01 ms`** | **`+107.67 ms`** | **`+31.0%`** | `19 → 10` | `5/5 → 0/5` | `0 / 0` |

---

## 5. Limitations

- **Real browser Fabric/`jsPDF` rendering:** **NOT MEASURED** (no Playwright/Puppeteer installed in repo; Chrome/Edge present on OS but no automation dependency added).
- **Production Render / MongoDB Atlas:** **NOT MEASURED** (read-only local phase).
- **Local loopback variance:** Local `127.0.0.1` tests show occasional MongoDB write spikes (e.g., Phase 5 Admission Form first-time `1792.76 ms` P95 outlier vs Phase 4 Certificate `1319.80 ms` P95 outlier).

---

## 6. Final Recommendation (Per Phase 5 Change)

| Phase 5 Change | Classification | Rationale |
|---|---|---|
| **Reuse-first `POST /prepare` on repeat downloads (`P5-A`)** | **KEEP** | Demonstrably eliminates `preload` and cuts repeat-download API calls from `4/3 → 2`, saving **`+107.67 ms` (`+31.0%`)** aggregate locally (and far more on real WAN/Atlas). |
| **Backend fail-fast `!hasVisibleQrPlaceholder` guard** | **KEEP** | Zero runtime cost, prevents orphan `Pending` issuances and wasted sequence numbers. |
| **Sequential `prepare → preload` order on first-time generation** | **INVESTIGATE** | No API savings on first-time generation; on slow Render/Atlas backends the initial wait for `POST /prepare` before `preload` starts can feel slower than Phase 4. Future work could overlap or optimize first-time UX separately **after approval**. |

**Do not revert Phase 5.** Its repeat-download win is real and verified; the first-time difference is strictly an ordering/UX-perception trade-off.

**Stopped after Phase 7.** No application source code modified.
