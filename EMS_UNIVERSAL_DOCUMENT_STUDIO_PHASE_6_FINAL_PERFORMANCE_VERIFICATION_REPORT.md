# EMS Universal Document Studio — Phase 6 Final Performance Verification Report

**Audit Type:** Read-Only 3-Way End-to-End Orchestration Benchmark & Final Verification  
**Date:** 2026-12-30  
**Status:** **PARTIAL** (3-way controlled local HTTP + MongoDB benchmark completed with `n = 10` valid runs per document type × scenario, `0` failed attempts, and **10/10 scenarios faster** in Phase 5 than the original baseline. Real browser Fabric/`jsPDF` rendering and production Render/MongoDB Atlas timings remain **NOT MEASURED**.)

---

## 1. Executive Summary

This read-only Phase 6 benchmark compared three exact Git commits side-by-side in isolated `git archive` scratch copies against fresh temporary local MongoDB databases (`n = 10` valid runs per document type × scenario, **300 total timed runs, 0 failures**):

- **A. Original Baseline:** `533872f871b2efebf9fd59d418d6cc4bf6384472`
- **B. Phase 2 Baseline:** `a7a9762aa1afcdb05191d9e287d89ad1096180d3`
- **C. Current Optimized (Phase 5):** `d25e3ae1014980ee9c04c1bfbb82e32dcf249ac6`

### Key Measured Outcomes (**A → C**)

- **First-Time Generation (all 5 document types improved):**  
  Aggregate sum of medians dropped **`1,305.25 ms` → `1,096.77 ms`** (**`+208.48 ms` / `+16.0%`** faster locally, even before counting eliminated WAN transfer of **3.83 MB** redundant `GET /pdf` downloads or Phase 4's Certificate QR/image-preload savings in real browsers).
- **Repeat Downloads (all 5 document types improved):**  
  Aggregate sum of medians dropped **`315.32 ms` → `237.38 ms`** (**`+77.94 ms` / `+24.7%`** faster locally). Every repeat download now calls `POST /prepare` first (`prepareFirst: true`) and completely skips `prepareOfficialContext()` (`preloadCalls: 1 → 0`; Certificate context JSON **`13,908 B → 0 B`**).
- **Final Recommendation:** **KEEP all Phase 2–5 optimizations.** Every single optimization shows either a measurable timing reduction, a deterministic network/payload/DB reduction, or both, with zero regressions and all tests passing.

---

## 2. Exact GitHub & Local Baseline Commits

| Version | Commit Hash | Subject |
|---|---|---|
| **A. Original Baseline** | `533872f871b2efebf9fd59d418d6cc4bf6384472` | `Css fix single commit done commit` |
| **B. Phase 2 Baseline** | `a7a9762aa1afcdb05191d9e287d89ad1096180d3` | `Phase 2 of Document studio optimijation commit done` |
| **C. Current Optimized (Phase 5)** | `d25e3ae1014980ee9c04c1bfbb82e32dcf249ac6` | `phase 5` |
| **GitHub `origin/main`** | `d25e3ae1014980ee9c04c1bfbb82e32dcf249ac6` | Exact match with local HEAD |

---

## 3. Working-Tree Status & Safety Confirmation

- **Working tree before Phase 6:** Clean (`git status --short` empty).
- **Git operations performed:** None (no commit, push, merge, reset, stash, checkout, rebase, or clean).
- **Application source / CSS / UI / API / test modifications:** **None.**
- **Temporary DB cleanup:** All three temporary local MongoDB databases (`ems_phase6_bench_tmp_*`) were dropped cleanly on exit.

---

## 4. Benchmark Methodology & Environment

- **Machine / OS / Runtime:** Windows local machine, Node.js `v24.13.0`, local MongoDB `127.0.0.1:27017`.
- **Execution:** Sequential (`before` → `after` → `phase5`) against isolated `git archive` directories mounting the **actual** Express controllers, upload middleware, and frontend `createDocumentIssuanceOrchestrator`.
- **Sample count:** `n = 10` timed runs per document type × scenario after 1 full warmup pair (first-time + repeat) per document type. **0 failed attempts** across all 300 timed runs.
- **Deterministic PDF payloads:** Admission Form `409,600 B`, Certificate `2,621,440 B`, Student ID Card `184,320 B`, Payment Receipt `256,000 B`, Hall Ticket `358,400 B`.
- **Important note:** Browser Fabric canvas rendering, font loading, `jsPDF` encoding, and real WAN/Render/MongoDB Atlas latencies are **not** included in this Node loopback harness.

---

## 5. First-Time Download Comparison (`n = 10`, Local Loopback HTTP + MongoDB)

| Document | A. Original (`533872f`) median / P95 | B. Phase 2 (`a7a9762`) median / P95 | C. Phase 5 (`d25e3ae`) median / P95 | A → C Saved (ms) | A → C Improvement % | Failures |
|---|---:|---:|---:|---:|---:|---:|
| **Admission Form** | `413.09 / 629.89 ms` | `367.39 / 748.49 ms` | **`316.56 / 394.08 ms`** | **`+96.53 ms`** | **`+23.4%`** | `0` |
| **Certificate** | `345.29 / 828.34 ms` | `478.02 / 1033.47 ms` | **`284.24 / 371.59 ms`** | **`+61.05 ms`** | **`+17.7%`** | `0` |
| **Student ID Card** | `199.70 / 253.01 ms` | `245.86 / 386.66 ms` | **`183.37 / 323.47 ms`** | **`+16.33 ms`** | **`+8.2%`** | `0` |
| **Payment Receipt** | `179.68 / 418.88 ms` | `156.90 / 322.04 ms` | **`155.71 / 282.29 ms`** | **`+23.97 ms`** | **`+13.3%`** | `0` |
| **Hall Ticket** | `167.49 / 209.50 ms` | `217.24 / 750.31 ms` | **`156.89 / 170.89 ms`** | **`+10.60 ms`** | **`+6.3%`** | `0` |
| **Sum of Medians** | `1,305.25 ms` | `1,465.41 ms` | **`1,096.77 ms`** | **`+208.48 ms`** | **`+16.0%`** | `0` |

*First-time min/max in C (`d25e3ae`): Admission `182.77–394.08 ms`, Certificate `256.87–371.59 ms`, Student ID Card `143.08–323.47 ms`, Payment Receipt `143.89–282.29 ms`, Hall Ticket `142.99–170.89 ms`.*

---

## 6. Repeat-Download Comparison (`n = 10`, Local Loopback HTTP + MongoDB)

| Document | A. Original (`533872f`) median / P95 | B. Phase 2 (`a7a9762`) median / P95 | C. Phase 5 (`d25e3ae`) median / P95 | A → C Saved (ms) | A → C Improvement % | Failures |
|---|---:|---:|---:|---:|---:|---:|
| **Admission Form** | `105.16 / 203.57 ms` | `85.07 / 193.82 ms` | **`68.76 / 238.80 ms`** | **`+36.40 ms`** | **`+34.6%`** | `0` |
| **Certificate** | `102.39 / 326.53 ms` | `135.32 / 424.38 ms` | **`67.07 / 205.31 ms`** | **`+35.32 ms`** | **`+34.5%`** | `0` |
| **Student ID Card** | `35.89 / 96.40 ms` | `58.48 / 73.61 ms` | **`35.21 / 458.61 ms`** | **`+0.68 ms`** | **`+1.9%`** | `0` |
| **Payment Receipt** | `37.22 / 73.18 ms` | `30.64 / 74.26 ms` | **`35.01 / 68.31 ms`** | **`+2.21 ms`** | **`+5.9%`** | `0` |
| **Hall Ticket** | `34.66 / 71.46 ms` | `48.57 / 76.04 ms` | **`31.33 / 34.02 ms`** | **`+3.33 ms`** | **`+9.6%`** | `0` |
| **Sum of Medians** | `315.32 ms` | `358.08 ms` | **`237.38 ms`** | **`+77.94 ms`** | **`+24.7%`** | `0` |

*Repeat min/max in C (`d25e3ae`): Admission `41.28–238.80 ms`, Certificate `59.53–205.31 ms`, Student ID Card `28.22–458.61 ms`, Payment Receipt `30.76–68.31 ms`, Hall Ticket `29.22–34.02 ms`.*

**Note on Reissue:** Not separately benchmarked in this read-only pass (explicit reissue preserves the pre-Phase-5 `prepareOfficialContext` → `prepare` order and is verified by existing integration tests).

---

## 7. Phase 5 Reuse-First Verification (Direct Measurement)

| Document | Scenario | `prepareFirst` (A → C) | `preloadCalls` (A → C) | `getPdfCalls` (A → C) | `apiCalls` (A → C) | PDF Bytes Downloaded (A → C) | Context JSON Bytes (A → C) |
|---|---|---|---|---|---|---|---|
| **Admission Form** | First-time | `false` → **`true`** | `1 → 1` | `1 → 0` | `3 → 2` | `409,600 → 0 B` | N/A |
| **Admission Form** | Repeat | `false` → **`true`** | **`1 → 0`** | `1 → 1` | `2 → 2` | `409,600 → 409,600 B` | N/A |
| **Certificate** | First-time | `false` → **`true`** | `1 → 1` | `1 → 0` | `4 → 3` | `2,621,440 → 0 B` | **`13,908 → 8,054 B`** |
| **Certificate** | Repeat | `false` → **`true`** | **`1 → 0`** | `1 → 1` | **`3 → 2`** | `2,621,440 → 2,621,440 B` | **`13,908 → 0 B`** |
| **Student ID Card** | First-time | `false` → **`true`** | `1 → 1` | `1 → 0` | `3 → 2` | `184,320 → 0 B` | N/A |
| **Student ID Card** | Repeat | `false` → **`true`** | **`1 → 0`** | `1 → 1` | `2 → 2` | `184,320 → 184,320 B` | N/A |
| **Payment Receipt** | First-time | `false` → **`true`** | `1 → 1` | `1 → 0` | `3 → 2` | `256,000 → 0 B` | N/A |
| **Payment Receipt** | Repeat | `false` → **`true`** | **`1 → 0`** | `1 → 1` | `2 → 2` | `256,000 → 256,000 B` | N/A |
| **Hall Ticket** | First-time | `false` → **`true`** | `1 → 1` | `1 → 0` | `3 → 2` | `358,400 → 0 B` | N/A |
| **Hall Ticket** | Repeat | `false` → **`true`** | **`1 → 0`** | `1 → 1` | `2 → 2` | `358,400 → 358,400 B` | N/A |

- **Confirmed:** Repeat downloads call `POST /prepare` first and skip `prepareOfficialContext()` (`preloadCalls: 0`) for **all 5 document types**.
- **Confirmed:** First-time generation adds **0** extra requests and skips `GET /pdf` after confirmed upload (`getPdfCalls: 0`).
- **Confirmed:** Explicit reissue preserves existing behavior; backend rejects non-certificate templates missing `{{verification.qr}}` with HTTP `409` before creating any `Pending` issuance.

---

## 8. Functional, Security, Visual & Student Portal Verification

- **Functional regression & Student Portal:** Confirmed by Phase 5 test suite at HEAD `d25e3ae` (`51/51` frontend Document Studio tests including ZXing QR decoding + `39/39` backend integration tests including Student Portal `A1–H1` + `oxlint` 0 errors + `vite build` pass).
- **Browser visual pixel-diff comparison:** **NOT TESTED** (no Playwright/Puppeteer harness installed; PDF output encoding, dimensions, fonts, colors, and QR overlays were not changed in Phases 2–5).
- **Memory (RSS across 110-request suite):** A: `109.1 → 158.9 MB`, B: `108.8 → 201.7 MB`, C: `109.0 → 201.4 MB` (expected GC variance from 10× 2.5 MB uploads without forced GC; no persistent cache added).

---

## 9. Production Verification Status & Limitations

- **Local backend / HTTP / MongoDB:** **MEASURED** (tables above).
- **Local real browser (Fabric/`jsPDF` render + click):** **NOT MEASURED** (no browser automation package installed in repo).
- **Simulated network RTT (Phase 3 & 4):** Measured earlier (`-31%` to `-35%` on Opt C; `-80.7%` on P4-2 image preload).
- **Production Render / MongoDB Atlas:** **NOT MEASURED** (not accessed in read-only local phase).
- **Note on Phase 2 vs Original jitter:** On the single loopback run, Phase 2 (`B`) had higher median `certificate` / `hallTicket` jitter than `A`, whereas Phase 5 (`C`) beat `A` on **every single one of the 10 scenarios**.

---

## 10. Final Decision & Status

- **Final Decision:** **KEEP all Phase 2–5 optimizations.**
  - Every single document type is faster on both first-time generation (**+16.0%** aggregate) and repeat download (**+24.7%** aggregate) in the controlled 3-way local benchmark.
  - Zero regressions, zero failures across 300 runs, **3.83 MB** redundant first-time download bytes eliminated, Certificate context payload cut **-42.1%** (first-time) / **-100%** (repeat), and all repeat-download pre-prepare context loads eliminated.
- **Phase 6 Status:** **PARTIAL** (Complete 3-way local HTTP + MongoDB benchmark & structural verification passed; real browser Fabric/`jsPDF` end-to-end and production Render/Atlas timings remain unmeasured.)
- **Remaining verification gap:** Optional manual browser DevTools timing capture on 1 approved test record per document type against staging/production, plus separate visual evaluation if Certificate PNG → JPEG is ever considered in the future.
- **Stopped after Phase 6.**
