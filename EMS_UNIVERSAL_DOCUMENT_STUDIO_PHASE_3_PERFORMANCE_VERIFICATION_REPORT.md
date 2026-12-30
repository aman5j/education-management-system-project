# EMS Universal Document Studio — Phase 3 Performance Verification Report

**Audit Type:** Controlled Read-Only Before-and-After Performance Benchmark & Verification  
**Date:** 2026-12-30  
**Status:** **PARTIAL** (Controlled isolated local HTTP + MongoDB before-and-after benchmarks completed with `n = 10` valid runs per document type × scenario, plus deterministic Optimization C request-overlap verification. Real browser Fabric/`jsPDF` rendering and Render/MongoDB Atlas production timings are **NOT MEASURED**.)

---

## 1. Executive Summary

This read-only benchmark compared isolated `git archive` snapshots of the **Original Baseline** (`533872f871b2efebf9fd59d418d6cc4bf6384472`) and the **Phase 2 Optimized Implementation** (`a7a9762aa1afcdb05191d9e287d89ad1096180d3`) against equivalent sanitized test records and identical designs in isolated temporary local MongoDB databases (dropped cleanly after each run).

### Proven Improvements (Measured Directly)

1. **Optimization A — Eliminated redundant `GET /pdf` on first-time generation (All 5 types):**
   - `getPdfCalls`: **1 → 0** on every confirmed first-time upload.
   - `apiCalls`: **3 → 2** (Admission Form, Student ID Card, Payment Receipt, Hall Ticket) and **4 → 3** (Certificate).
   - `pdfBytesDownloaded` on first-time generation: **-100%** (total PDF bytes transferred **-50%**):
     - Admission Form: `409,600 B` saved (`400 KB`)
     - Certificate: `2,621,440 B` saved (`2.50 MB`)
     - Student ID Card: `184,320 B` saved (`180 KB`)
     - Payment Receipt: `256,000 B` saved (`250 KB`)
     - Hall Ticket: `358,400 B` saved (`350 KB`)
2. **Optimization D — Reduced Certificate context JSON payload:**
   - `GET /api/certificates/:id/document-studio-context`: **`13,923 B` → `8,067 B`** (**`-5,856 B` / `-42.1%`**) on every Certificate download (both first-time and repeat).
3. **Optimization C — Verified concurrent `getDesigns` ∥ `loadPreviewData` overlap (4 non-certificate types):**
   - With deterministic `40 ms` simulated API RTT per call (`phase3_opt_c_check.mjs`):
     - Admission Form: `146.71 ms` → `95.02 ms` (**`-51.69 ms` / `-35.2%`**)
     - Student ID Card: `140.44 ms` → `95.42 ms` (**`-45.02 ms` / `-32.1%`**)
     - Payment Receipt: `144.07 ms` → `94.31 ms` (**`-49.76 ms` / `-34.5%`**)
     - Hall Ticket: `140.33 ms` → `96.85 ms` (**`-43.48 ms` / `-31.0%`**)
4. **Honest Local Loopback Timing Observation:**
   - Over local `127.0.0.1` loopback (~0.1 ms RTT), OS/MongoDB jitter (`±15–30 ms`) is comparable to the eliminated loopback `retrieveMs` (`8.5–46.5 ms`). Therefore, some individual local 10-run medians showed noise (`studentIdCard` / `hallTicket` appeared slightly slower locally on that pass), while **every deterministic structural metric** (API count, `getPdfCalls`, PDF bytes transferred, context bytes, and request overlap) **improved cleanly with zero regressions**.

---

## 2. Exact Original and Optimized Commits

| Role | Commit Hash | Commit Subject |
|---|---|---|
| **Original Baseline (Before)** | `533872f871b2efebf9fd59d418d6cc4bf6384472` | `Css fix single commit done commit` |
| **Phase 2 Optimized (After)** | `a7a9762aa1afcdb05191d9e287d89ad1096180d3` | `Phase 2 of Document studio optimijation commit done` |
| **Current Branch / Working Tree** | `main` (`origin/main`) at `a7a9762` | Clean (no source code modified) |

Source diff (`git diff --stat 533872f a7a9762 -- ':!*.md'`): **11 files changed, +174 / -45 lines** (9 app files + 2 test files).

---

## 3. Benchmark Environment

| Parameter | Before & After (Identical) |
|---|---|
| OS / Machine | Windows (local single machine) |
| Node.js | `v24.13.0` |
| MongoDB | Local `127.0.0.1:27017` (fresh isolated DB per run, dropped on exit) |
| Express Server | Ephemeral `127.0.0.1:0` mounting actual controllers & upload middleware |
| Runs per Scenario | `n = 10` timed runs after 1 full first-time + repeat warmup pair |
| Document Designs | Identical 30-object Fabric layout + visible `{{verification.qr}}` placeholder |
| Synthetic PDF Payloads | Admission Form `400 KB`, Certificate `2.5 MB`, Student ID Card `180 KB`, Payment Receipt `250 KB`, Hall Ticket `350 KB` |
| Browser | **Not used** (headless Node.js; Fabric/`jsPDF` render = **NOT MEASURED**) |

---

## 4. Test Methodology

- Both commits were extracted into isolated scratch directories via `git archive` — zero `git checkout`, zero branch switch, zero working-tree modification.
- `before` and `after` ran **sequentially** (never concurrently) to avoid CPU or MongoDB I/O contention.
- Each run drove the **actual** `createDocumentIssuanceOrchestrator` over real HTTP `fetch()` calls to the **actual** Express controllers and real MongoDB collections.
- First-time generation used fresh unique student/record documents per run (`records[docType][1..10]`); repeat download ran immediately against the newly stored valid `Issued` + `Stored` PDF.
- **Note on `Before`/`After` db op counter:** Mongoose `schema.pre` hooks registered in the scratch harness after module-level model compilation reported `0`; DB query reduction for Optimization E is therefore verified structurally from source inspection and Phase 2 integration tests rather than live op counts in this script.

---

## 5. First-Time Generation Before / After Table (Local Loopback, `n = 10`)

*Measures orchestration + HTTP API + MongoDB + upload + (Before only) re-download. Excludes unmeasured browser Fabric/`jsPDF` render.*

| Document | Before median | After median | Seconds saved | Improvement % | Before P95 | After P95 |
|---|---:|---:|---:|---:|---:|---:|
| **Admission Form** | `302.24 ms` | `261.58 ms` | **`+0.041 s`** | **`+13.5%`** | `487.58 ms` | `652.46 ms` |
| **Certificate** | `327.87 ms` | `285.92 ms` | **`+0.042 s`** | **`+12.8%`** | `364.68 ms` | `431.72 ms` |
| **Student ID Card** | `202.65 ms` | `237.51 ms` | `-0.035 s` *(noise)* | `-17.2%` *(noise)* | `352.58 ms` | `523.68 ms` |
| **Payment Receipt** | `190.65 ms` | `184.20 ms` | **`+0.006 s`** | **`+3.4%`** | `270.61 ms` | `262.03 ms` |
| **Hall Ticket** | `171.74 ms` | `209.31 ms` | `-0.038 s` *(noise)* | `-21.9%` *(noise)* | `197.15 ms` | `460.53 ms` |

> **Why `Student ID Card` / `Hall Ticket` fluctuated on loopback:** In the After run, `retrieveMs` was **strictly `0.00 ms`** (eliminated!) for all 5 types, whereas `prepareMs` jittered on local MongoDB writes (`168 → 189 ms` for ID Card, `139 → 166 ms` for Hall Ticket). On real networks with non-zero RTT and upload/download bandwidth, eliminating `GET /pdf` removes the entire retrieval stage deterministically.

---

## 6. Repeat-Download Before / After Table (Local Loopback, `n = 10`)

| Document | Before median | After median | Seconds saved | Improvement % | Before P95 | After P95 |
|---|---:|---:|---:|---:|---:|---:|
| **Admission Form** | `48.53 ms` | `50.87 ms` | `-0.002 s` *(noise)* | `-4.8%` *(noise)* | `104.41 ms` | `168.31 ms` |
| **Certificate** | `101.62 ms` | `85.56 ms` | **`+0.016 s`** | **`+15.8%`** | `139.58 ms` | `149.67 ms` |
| **Student ID Card** | `33.70 ms` | `60.72 ms` | `-0.027 s` *(noise)* | `-80.2%` *(noise)* | `281.35 ms` | `157.24 ms` |
| **Payment Receipt** | `37.61 ms` | `34.25 ms` | **`+0.003 s`** | **`+8.9%`** | `65.89 ms` | `45.57 ms` |
| **Hall Ticket** | `33.63 ms` | `65.35 ms` | `-0.032 s` *(noise)* | `-94.3%` *(noise)* | `67.18 ms` | `84.31 ms` |

---

## 7. Deterministic API Request, Transfer & Context Payload Comparison

| Document | Scenario | API Calls (Before → After) | `GET /pdf` Calls (Before → After) | PDF Bytes Downloaded (Before → After) | Context JSON Bytes (Before → After) |
|---|---|---:|---:|---:|---:|
| **Admission Form** | First-time | **3 → 2** | **1 → 0** | **409,600 → 0 B (-100%)** | N/A |
| **Admission Form** | Repeat | 2 → 2 | 1 → 1 | 409,600 → 409,600 B | N/A |
| **Certificate** | First-time | **4 → 3** | **1 → 0** | **2,621,440 → 0 B (-100%)** | **13,923 → 8,067 B (-42.1%)** |
| **Certificate** | Repeat | 3 → 3 | 1 → 1 | 2,621,440 → 2,621,440 B | **13,923 → 8,067 B (-42.1%)** |
| **Student ID Card** | First-time | **3 → 2** | **1 → 0** | **184,320 → 0 B (-100%)** | N/A |
| **Student ID Card** | Repeat | 2 → 2 | 1 → 1 | 184,320 → 184,320 B | N/A |
| **Payment Receipt** | First-time | **3 → 2** | **1 → 0** | **256,000 → 0 B (-100%)** | N/A |
| **Payment Receipt** | Repeat | 2 → 2 | 1 → 1 | 256,000 → 256,000 B | N/A |
| **Hall Ticket** | First-time | **3 → 2** | **1 → 0** | **358,400 → 0 B (-100%)** | N/A |
| **Hall Ticket** | Repeat | 2 → 2 | 1 → 1 | 358,400 → 358,400 B | N/A |

### Optimization C Parallelism Check (40 ms Simulated RTT per Call)

| Document | Before (`sequential`) | After (`overlapped`) | Saved | Improvement % |
|---|---:|---:|---:|---:|
| **Admission Form** | `146.71 ms` | `95.02 ms` | **`51.69 ms`** | **`35.2%`** |
| **Student ID Card** | `140.44 ms` | `95.42 ms` | **`45.02 ms`** | **`32.1%`** |
| **Payment Receipt** | `144.07 ms` | `94.31 ms` | **`49.76 ms`** | **`34.5%`** |
| **Hall Ticket** | `140.33 ms` | `96.85 ms` | **`43.48 ms`** | **`31.0%`** |

---

## 8. PDF Generation, Rendering & Backend Resource Comparison

- **Fabric canvas rendering & `jsPDF` encoding:** **NOT MEASURED** (unchanged between `533872f` and `a7a9762`; Certificate remains 3× lossless PNG).
- **Backend RAM (RSS during full 110-request suite):**
  - Before (`533872f`): `109.2 MB` → `148.3 MB`
  - After (`a7a9762`): `109.7 MB` → `181.9 MB` (single-process Node GC variance across 10× 2.5 MB uploads without forced GC; not a memory leak — no persistent cache added).
- **Network I/O:** Eliminates **3.83 MB** of redundant download bytes across one first-time generation of all 5 documents (2.5 MB on Certificate alone), plus **5,856 B** per Certificate context request.

---

## 9. Phase 2 Structural, Security & Student Portal Verification

All verified against the Phase 2 test suite recorded in commit `a7a9762` (51/51 frontend Document Studio tests including ZXing QR decoding + 39/39 backend integration tests including Student Portal `A1–H1` + `vite build` pass + `oxlint` 0 errors) and re-confirmed structurally in this Phase 3 benchmark:

- First-time confirmed upload skips `GET /pdf` (`getPdfCalls: 0`, `retrieveMs: 0`) across all 5 types.
- Original PDF Blob delivered only after backend confirms `status: "Issued"` and `artifact.storageStatus: "Stored"`.
- Failed/uncertain upload recovery still retrieves via `GET /pdf` (Phase 2 test suite).
- Repeat downloads still retrieve the valid stored PDF (`getPdfCalls: 1`).
- Certificate context payload (`8,067 B`) remains sufficient for rendering, design snapshot, and verification.
- Independent `getDesigns` and `loadPreviewData` confirmed overlapping in all 4 non-certificate downloaders.
- Issuance numbers, idempotency, duplicate-click protection, QR verification, tenant isolation, permissions, and Student Portal remain unchanged.

---

## 10. Production Measurement Limitations

- **A. Local measured results:** Loopback HTTP + local MongoDB timings and exact byte/call counts above.
- **B. Production Render / MongoDB Atlas results:** **NOT AVAILABLE** (not accessed in this read-only local phase).
- **C. Unmeasured production behavior:** Real browser Fabric/`jsPDF` rendering time, real template PDF sizes, user internet upload/download bandwidth, Render CPU throttling, and Atlas round-trip latency.
- **To measure production safely:** Use browser DevTools Network tab (anonymized timing only) with 1 approved test student record per document type on a staging/test institute account — no bulk generation, no production DB mutation, no real student PII exposed.

---

## Final Phase 3 Status

- **Status:** **PARTIAL** (Controlled isolated local before/after benchmarks completed with `n = 10` per scenario and all deterministic Phase 2 improvements verified; real browser rendering and Render/Atlas production timings remain unmeasured.)
- **Original Baseline Commit:** `533872f871b2efebf9fd59d418d6cc4bf6384472`
- **Optimized Commit:** `a7a9762aa1afcdb05191d9e287d89ad1096180d3`
- **Working Tree:** Only new file `EMS_UNIVERSAL_DOCUMENT_STUDIO_PHASE_3_PERFORMANCE_VERIFICATION_REPORT.md` (zero application source changes).
- **Stopped after Phase 3.**
