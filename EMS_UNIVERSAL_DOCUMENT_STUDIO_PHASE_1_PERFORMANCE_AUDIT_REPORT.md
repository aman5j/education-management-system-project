# EMS Universal Document Studio — Phase 1 Performance Audit Report

**Audit Type:** Fresh Read-Only Performance Audit & Download Timing Baseline  
**Date:** 2026-12-30  
**Status:** **PARTIAL** (Complete static end-to-end code trace + unit/integration test verification + local pure-CPU micro-benchmarks completed; live end-to-end browser click-to-PDF-ready, HTTP API, MongoDB Atlas, and Render production timings are **NOT MEASURED** because backend/frontend servers were not running locally.)

---

## 1. Executive Summary

This read-only audit traced the complete download execution path for all five Universal Document Studio document types (**Admission Form**, **Certificate**, **Student ID Card**, **Payment Receipt**, and **Hall Ticket**), plus the **Student Portal** official document preview/download flow, and ran reproducible local CPU micro-benchmarks on the actual backend services.

### Key Evidence-Backed Findings

1. **Double full-binary PDF transfer on every first-time generation (All 5 types):**  
   In `frontend/src/document-studio/core/documentIssuanceOrchestrator.js`, after generating the PDF in the browser and uploading it via `POST /api/document-issuances/:id/artifact`, the frontend immediately calls `GET /api/document-issuances/:id/pdf` to re-download the exact same PDF binary it just uploaded. On the backend, the PDF is held in memory (`multer.memoryStorage()`), hashed with SHA-256, stored as BSON `Buffer` in MongoDB, then re-read from MongoDB, re-hashed with SHA-256, and streamed back over HTTP before the user's download starts.
2. **Pre-prepare context & design loading runs even on repeat downloads (All 5 types):**  
   Before calling `POST /api/document-issuances/prepare` (which checks if a reusable `Issued` + `Stored` PDF already exists), the orchestrator always executes `generator.prepareOfficialContext(recordOrId)`.
   - For **Admission Form, Student ID Card, Payment Receipt, and Hall Ticket**, this executes a sequential chain: `getDesigns({ documentType, status: "Active" })` → `getDesign(id)` → `Promise.allSettled([getRecord(id), getSettings()])` (with 60s in-memory caching for designs and settings, but zero caching for the source record).
   - For **Certificate**, this calls `GET /api/certificates/:id/document-studio-context`, which loads `Certificate` + `CertificateDesign` + `InstituteSettings` and returns the **entire Fabric JSON twice** in the same JSON response (`data.design.designConfiguration.fabric` AND `data.designSnapshot.layout.fabric`).
3. **Certificate PDFs use lossless PNG at 3× resolution instead of JPEG 0.89 (Certificate only):**  
   While the other four document types use `createDocumentPdfBlob` (`multiplier: 3`, `imageFormat: "jpeg"`, `imageQuality: 0.89`, plus lossless PNG QR overlays), Certificate uses `frontend/src/pages/admin/certificate-designs/certificatePdfRenderer.js` (`canvasToPngBlob(canvas, 3)` at `1123×794 × 3 = 3369×2382` pixels). It also still calls `addLosslessQrOverlays(pdf, qrOverlays)` even though the entire canvas is already lossless PNG. Larger PNG PDFs multiply upload time, MongoDB BSON read/write cost, server RAM buffering, and re-download time.
4. **Sequential HTTP round-trip on repeat downloads (All 5 types):**  
   Even when `POST /api/document-issuances/prepare` finds a valid reusable PDF (HTTP 200, `reusedExisting: true`), it still calls `prepareIssuanceVerification({ skipQrImage: true })` (extra `DocumentVerification` DB lookup) and returns JSON only, forcing a separate `GET /api/document-issuances/:id/pdf` round-trip.
5. **What is already optimized (verified in code):**
   - `documentDesignService.js` and `instituteSettingsService.js` have 60-second session-scoped in-memory caches with in-flight deduplication and `BroadcastChannel` invalidation.
   - All 4 non-certificate preview mappers (`admissionFormMapper.js`, `studentIdCardMapper.js`, `paymentReceiptMapper.js`, `hallTicketMapper.js`) load record + settings concurrently via `Promise.allSettled`.
   - `documentPreviewRenderer.js` preloads all non-QR image assets concurrently via `Promise.all`.
   - `documentIssuanceContext.service.js` loads authoritative source and design concurrently via `Promise.all`.
   - `findReusableIssuedDocument` uses `verifyDocumentIssuanceArtifactMetadata` (metadata-only, **no** `pdfData` binary read or rehash on reuse check) and runs it concurrently with `DocumentVerification.findOne`.
   - `DocumentIssuance`, `DocumentIssuanceArtifact`, and `DocumentVerification` have well-targeted compound and partial unique indexes.
   - `skipQrImage: Boolean(prepared.reusedExisting)` already skips `QRCode.toDataURL` (~84 ms CPU) on repeat downloads.

### Measured Local CPU Baseline (NOT Production Network Timings)

| Operation (Actual Backend Code, Node v24.13.0, n = 25) | Payload | Median | P95 |
|---|---:|---:|---:|
| `computeDocumentContentFingerprint` (small, 15 objects) | 5,742 B JSON | **1.259 ms** | 1.735 ms |
| `computeDocumentContentFingerprint` (medium, 45 objects) | 17,150 B JSON | **3.162 ms** | 6.092 ms |
| `computeDocumentContentFingerprint` (large, 45 objects + 500 KB base64 img) | 699,909 B JSON | **13.489 ms** | 14.962 ms |
| `generateDocumentVerificationQrDataUrl` (`scale: 12`, ECL `M`) | 8,138 chars | **84.414 ms** | 93.642 ms |
| PDF validate + SHA-256 hash (upload / retrieve) | 200 KB | **0.864 / 0.892 ms** | 1.222 / 1.415 ms |
| PDF validate + SHA-256 hash (upload / retrieve) | 500 KB | **2.114 / 2.146 ms** | 2.848 / 2.853 ms |
| PDF validate + SHA-256 hash (upload / retrieve) | 2.5 MB | **11.073 / 11.192 ms** | 11.447 / 11.511 ms |
| PDF validate + SHA-256 hash (upload / retrieve) | 5.0 MB | **22.295 / 22.225 ms** | 23.000 / 22.785 ms |

> **Critical conclusion:** Hashing and fingerprinting CPU time is small on typical documents. User-visible waiting time is structurally dominated by **sequential API round-trips**, **pre-prepare full context/design loading**, **client-side 3× raster canvas/PDF encoding (especially PNG for Certificates)**, and **double full-binary network/MongoDB transfer on first-time generation**.

---

## 2. GitHub and Local Baseline Verification

| Check | Result |
|---|---|
| Repository Branch | `main` (`origin/main`) |
| Exact Local Commit Hash | `3777d6737bc55f328a637598ff975ef263645460` |
| Commit Subject | `Document Studio Certificates Optimijation Phase 1 Read only Audit commit` |
| Remote `origin/main` Hash | `3777d6737bc55f328a637598ff975ef263645460` (exact match) |
| Remote URL | `https://github.com/aman5j/education-management-system-project.git` |
| Working Tree Before Audit | Clean (no modified or untracked files) |
| Node.js / npm Version | `v24.13.0` / `11.21.1` |
| Frontend Key Dependencies | React `^19.2.8`, Vite `^8.3.0`, Fabric `^6.7.1`, jsPDF `^4.2.1`, Axios `^1.21.0` |
| Backend Key Dependencies | Express `^5.1.0`, Mongoose `^8.18.0`, Multer `^2.0.2`, QRCode `^1.5.4` |
| Local Services Detected | MongoDB listening on `127.0.0.1:27017` only (Backend `:5000` and Frontend `:5173` not running) |
| Existing Audit File Noted | `EMS_UNIVERSAL_DOCUMENT_STUDIO_PHASE_1_READ_ONLY_AUDIT_REPORT.md` (not modified) |
| Application Source Code Modified | **None** |

---

## 3. Complete Architecture and Workflow Traces

### 3.1 Shared Execution Backbone (All 5 Official Document Types)

1. **UI Trigger:** Admin clicks Download PDF → calls `runOfficialIssuanceAction()` (`frontend/src/utils/officialIssuanceUiAction.js`).
2. **Entry Wrapper:** `issueOfficialDocumentFromDocumentStudio()` (`frontend/src/utils/issueOfficialDocumentFromDocumentStudio.js`).
3. **Orchestrator:** `createDocumentIssuanceOrchestrator().issueOfficialDocument()` (`frontend/src/document-studio/core/documentIssuanceOrchestrator.js`).
   - Acquires in-memory lock `${documentType}:${sourceRecordId}` to block duplicate concurrent clicks.
   - Calls `generator.prepareOfficialContext(recordOrId)`.
   - Calls `POST /api/document-issuances/prepare` (`frontend/src/services/documentIssuanceClient.js`).
   - **Branch A (HTTP 200, `reusedExisting: true`):** Skips QR rendering, PDF generation, and upload. Proceeds directly to `GET /api/document-issuances/:id/pdf`.
   - **Branch B (HTTP 201, `status: "Pending"`):**
     - Checks for design drift (`serverDesignId`/`serverDesignVersion` vs local). If drift detected, invalidates cache and calls `prepareOfficialContext()` again.
     - Calls `generator.generateOfficialPdf(...)` to render Fabric canvas in-browser and produce a PDF `Blob`.
     - Validates `blob.size <= 10 MB`.
     - Uploads via `POST /api/document-issuances/:id/artifact` (`multipart/form-data`, field `pdf`).
     - Proceeds to `GET /api/document-issuances/:id/pdf`.
   - **Branch C (HTTP 202, `inProgress: true`):** Polls `GET /api/document-issuances/:id` every `2000 ms` (timeout `130000 ms`) until terminal, then calls `GET /api/document-issuances/:id/pdf`.
   - Calls `downloadDocumentPdfBlob(storedPdf.blob, safeDownloadBase)` (`URL.createObjectURL` → temporary `<a>.click()` → `URL.revokeObjectURL` after 2000 ms).
4. **Backend Routes & Middleware** (`backend/src/routes/documentIssuance.routes.js`):
   - `authenticate` + `authorizeRoles("admin")` on all routes.
   - `uploadDocumentIssuancePdf` (`multer.memoryStorage()`, 10 MB max, 1 file) on `POST /:id/artifact`.
5. **Backend `POST /api/document-issuances/prepare`** (`backend/src/controllers/documentIssuance.controller.js`):
   - If `designSnapshot.documentDesignId` is missing, runs `CertificateDesign.exists(...)` or `DocumentDesign.exists(...)`.
   - Calls `prepareReusableOrPendingIssuance()` (`backend/src/services/documentIssuance.service.js`):
     - Optional idempotency lookup (`DocumentIssuance.findOne`).
     - `prepareDocumentIssuanceFingerprint()` (`backend/src/services/documentIssuanceContext.service.js`): `Promise.all([loadAuthoritativeIssuanceSource, loadAuthoritativeIssuanceDesign])` → `computeDocumentContentFingerprint()` (NFC normalization + canonical key sort + `JSON.stringify` + SHA-256).
     - `findReusableIssuedDocument()`: queries `DocumentIssuance` (indexed by `idx_issuance_reusable_fingerprint`), then `Promise.all([verifyDocumentIssuanceArtifactMetadata (no pdfData), DocumentVerification.findOne])`.
     - On miss: validates parent refs (if reissue/supersede), checks `contentReservationKey` lock, allocates 2 atomic counters in `Promise.all` (`DocumentIssuanceCounter`), creates `Pending` `DocumentIssuance`.
   - Calls `prepareIssuanceVerification()` (`backend/src/services/documentVerification.service.js`): derives HMAC token, builds URL, runs `QRCode.toDataURL` (`skipQrImage: true` on reuse), looks up/creates `DocumentVerification`.
6. **Backend `POST /api/document-issuances/:id/artifact`** (`backend/src/services/documentIssuanceArtifactStorage.service.js`):
   - Buffers up to 10 MB in RAM via `multer.memoryStorage()`.
   - `getDocumentIssuancePdfMetadata()`: checks `%PDF-`, `%%EOF`, computes SHA-256.
   - Queries `DocumentIssuance` (`status: "Pending"`), checks previous `DocumentIssuanceArtifact`, upserts `pdfData` binary into MongoDB `documentissuanceartifacts`.
   - Calls `markIssuanceIssued()` to transition `Pending` → `Issued` (and for `certificate`, finds and supersedes prior `Issued` rows with fingerprints).
7. **Backend `GET /api/document-issuances/:id/pdf`**:
   - Queries `DocumentIssuance` (full doc) + `DocumentIssuanceArtifact` (`.select("+pdfData")`).
   - Calls `verifyDocumentIssuancePdfIntegrity()` (PDF header/EOF check, size check, full SHA-256 recompute + `timingSafeEqual`).
   - Streams buffer with `Content-Type: application/pdf`, `Cache-Control: private, no-store`, `res.end(buffer)`.

### 3.2 Document-Specific Differences

| Document Type | UI Trigger(s) | Pre-Prepare Context Calls | Design Page Size | Canvas Renderer | PDF Image Encoding | Backend Source Queries (`documentIssuanceContext`) |
|---|---|---|---|---|---|---|
| **Admission Form** | `Admissions.jsx:174` | `getDesigns` → `getDesign` → `Promise.allSettled([getAdmission, getSettings])` | `794 × 1123 px` (3× = `2382 × 3369`) | `renderDocumentPreviewCanvas` | JPEG `0.89` + lossless PNG QR overlay | `InstituteSettings` + `StudentAdmission` (populate `student_id`, `course_id`, `batch_id`) |
| **Certificate** | `Certificates.jsx:378` | `GET /api/certificates/:id/document-studio-context` (returns `design.designConfiguration.fabric` **AND** duplicate `designSnapshot.layout.fabric`) | `1123 × 794 px` (3× = `3369 × 2382`) | `renderCertificate` (`retina: true`) | **PNG** (`canvasToPngBlob`) **+ redundant `addLosslessQrOverlays`** | `InstituteSettings` + `Certificate` + `CertificateDesign` |
| **Student ID Card** | `Admissions.jsx`, `StudentTable.jsx:114` | `getDesigns` → `getDesign` → `Promise.allSettled([getAdmission, getSettings])` | `321 × 510 px` (3× = `963 × 1530`) | `renderDocumentPreviewCanvas` | JPEG `0.89` + lossless PNG QR overlay | `InstituteSettings` + `StudentAdmission` (populate `student_id`, `course_id`, `batch_id`) |
| **Payment Receipt** | `Payments.jsx:145`, `StudentPaymentHistory.jsx:193`, `ViewPayment.jsx:234` | `getDesigns` → `getDesign` → `Promise.allSettled([getPayment, getSettings])` | `794 × 1123 px` (3× = `2382 × 3369`) | `renderDocumentPreviewCanvas` | JPEG `0.89` + lossless PNG QR overlay | `InstituteSettings` + `Payment` (populate `student_id`, `admission_id` → `course_id`, `batch_id`) |
| **Hall Ticket** | `HallTicketManagement.jsx:667` | `getDesigns` → `getDesign` → `Promise.allSettled([getHallTicket, getSettings])` | `794 × 1123 px` (3× = `2382 × 3369`) | `renderDocumentPreviewCanvas` | JPEG `0.89` + lossless PNG QR overlay | `InstituteSettings` + `HallTicket` (populate `student_id`, `course_id`, `exam_id`) |

### 3.3 Student Portal Flow (Verified Preserved)

- **Component:** `frontend/src/components/student/OfficialDocumentsSection.jsx`
- **Service:** `backend/src/services/studentOfficialDocument.service.js`
- **Behavior:** Lists already-issued official documents via `fetchOwnedSourceIdsByType` (parallel queries per type) + `DocumentIssuance.find` + batch metadata-only `DocumentIssuanceArtifact.find` (no `pdfData` loaded on list).
- **Preview/Download:** Fetches directly via `getStudentOfficialDocumentPdf()` → `getDocumentIssuancePdf()` (single HTTP request, streams PDF, displays via `iframe src={objectUrl}` for preview or `<a download>` for download). No regeneration, no design loading, no fingerprinting, no upload.

---

## 4. Five-Document Performance Baseline

Because the backend (`:5000`) and frontend (`:5173`) were not running locally during this read-only audit, end-to-end browser click-to-PDF-ready, HTTP API, MongoDB query, upload, and retrieval timings are marked **NOT MEASURED**. Only actual measured CPU operations and verified architectural metrics are reported.

| Document | First-time PDF-ready time | Repeat PDF-ready time | API time | PDF generation time | Main bottleneck |
|---|---:|---:|---:|---:|---|
| **Admission Form** | NOT MEASURED | NOT MEASURED | NOT MEASURED (First: 5–6 HTTP calls; Repeat: 3–5 HTTP calls*) | NOT MEASURED (3× `2382×3369` JPEG 0.89) | Pre-prepare sequential design/data fetch + double PDF transfer on first-time + separate `/pdf` call on repeat |
| **Certificate** | NOT MEASURED | NOT MEASURED | NOT MEASURED (First: 4 HTTP calls; Repeat: 3 HTTP calls) | NOT MEASURED (3× `3369×2382` **PNG** + redundant QR overlay) | **Lossless PNG encoding** + **duplicate Fabric JSON in context response** + double PDF transfer on first-time |
| **Student ID Card** | NOT MEASURED | NOT MEASURED | NOT MEASURED (First: 5–6 HTTP calls; Repeat: 3–5 HTTP calls*) | NOT MEASURED (3× `963×1530` JPEG 0.89) | Pre-prepare sequential design/data fetch + double PDF transfer on first-time + separate `/pdf` call on repeat |
| **Payment Receipt** | NOT MEASURED | NOT MEASURED | NOT MEASURED (First: 5–6 HTTP calls; Repeat: 3–5 HTTP calls*) | NOT MEASURED (3× `2382×3369` JPEG 0.89) | Pre-prepare sequential design/data fetch + double PDF transfer on first-time + separate `/pdf` call on repeat |
| **Hall Ticket** | NOT MEASURED | NOT MEASURED | NOT MEASURED (First: 5–6 HTTP calls; Repeat: 3–5 HTTP calls*) | NOT MEASURED (3× `2382×3369` JPEG 0.89) | Pre-prepare sequential design/data fetch + double PDF transfer on first-time + separate `/pdf` call on repeat |

*\*HTTP call counts assume cold vs warm 60-second caches in `documentDesignService` and `instituteSettingsService`.*

### Test Environment & Measurement Methodology

- **OS / Runtime:** Windows, Node.js `v24.13.0`, npm `11.21.1`.
- **Unit/Integration Verification (Actual Run):** `node --test frontend/src/document-studio/core/documentPdfRenderer.test.js frontend/src/document-studio/core/officialIssuanceIntegration.test.js` → **13 / 13 passed** (`duration_ms: 8921.5083`).
- **CPU Micro-Benchmark (Actual Run, Read-Only Scratch Script):** `n = 25` timed iterations per case after 1 warmup run using `performance.now()` on real imported backend modules (`documentFingerprint.service.js`, `documentVerification.service.js`, `documentIssuanceArtifactStorage.service.js`).
- **PDF Sizes:** **NOT MEASURED** on real institute templates/records (no live backend session).
- **Production Disclaimer:** Local Node.js CPU timings do **not** represent Render server CPU throttling, shared memory pressure, MongoDB Atlas round-trip latency, or end-user bandwidth.

---

## 5. First-Time vs Repeat Download Comparison

| Stage | First-Time Generation (Cache Miss / No Reusable PDF) | Repeat Download (Valid `Issued` + `Stored` PDF Exists) |
|---|---|---|
| Pre-prepare design + source fetch | **Executed** (up to 4 API calls for 4 types; 1 oversized API call for Certificate) | **Executed unnecessarily** before reuse check |
| `POST /api/document-issuances/prepare` | Loads source + design + fingerprint + creates `Pending` + generates QR PNG (~84 ms CPU) + creates `DocumentVerification` | Loads source + design + fingerprint + metadata artifact check + `DocumentVerification` lookup (skips QR PNG) |
| Client Fabric render + PDF build | **Executed** (3× canvas + JPEG 0.89 or PNG for Certificate) | Skipped |
| `POST /api/document-issuances/:id/artifact` | **Executed** (uploads PDF up to 10 MB, RAM buffer, SHA-256, MongoDB write) | Skipped |
| `GET /api/document-issuances/:id/pdf` | **Executed redundantly** (re-reads same PDF from MongoDB, re-hashes SHA-256, streams back to client) | **Executed** (separate round-trip after `prepare`) |
| Browser Blob download | `createObjectURL` → `<a>.click()` → revoke in 2s | Same |

---

## 6. Evidence-Backed Bottleneck Analysis

| # | Bottleneck | File Path & Function | Evidence | Impact | Safe Potential Optimization |
|---|---|---|---|---|---|
| 1 | **Re-downloading freshly uploaded PDF** | `frontend/src/document-studio/core/documentIssuanceOrchestrator.js` (`issueOfficialDocument`) | After `uploadDocumentIssuanceArtifactFn`, always executes `await getDocumentIssuancePdfFn(issuanceId)` | Doubles network transfer, MongoDB binary read, and SHA-256 work on every first-time generation (largest impact on PNG Certificates) | Return/reuse the already-verified local `pdfResult.blob` once backend confirms `status: "Issued"` + `storageStatus: "Stored"` and matching `sha256Checksum` / `fileSizeBytes` (keep `GET /pdf` as fallback & for repeat downloads) |
| 2 | **Certificate uses lossless PNG + redundant QR overlay** | `frontend/src/pages/admin/certificate-designs/certificatePdfRenderer.js` (`createCertificatePdfBlob`) | Uses `canvasToPngBlob(canvas, 3)` (`3369×2382` PNG) instead of JPEG `0.89`, yet still calls `addLosslessQrOverlays(pdf, qrOverlays)` | Much larger Certificate PDFs (multi-MB), slower upload/store/read/download, higher RAM on Node/Render | Benchmark JPEG `0.89` (or configurable high quality `0.90–0.92`) + existing lossless PNG QR overlay (matching the other 4 types) — **only after visual quality approval** |
| 3 | **Duplicate Fabric JSON in Certificate context API** | `backend/src/controllers/certificateQr.controller.js` (`getCertificateDocumentStudioContext`) | Response returns both `data.design.designConfiguration.fabric` and identical `data.designSnapshot.layout.fabric` | Doubles JSON wire payload size and serialization/parse time on every Certificate download | Stop duplicating `layout.fabric` inside `designSnapshot` (or reuse `design.designConfiguration.fabric` on client after verifying no consumer depends on the duplicate) |
| 4 | **Pre-prepare context fetch on repeat downloads** | `frontend/src/document-studio/core/documentIssuanceOrchestrator.js` + 4 `*PdfDownloader.js` | `prepareOfficialContext()` always runs before `POST /api/document-issuances/prepare` | Wastes 1–4 API calls and JSON parsing when a reusable PDF already exists | Lightweight reuse-first check (or optional server fast-path endpoint) that verifies the active default design metadata & latest source `updatedAt`/fingerprint without transferring full Fabric JSON on repeat downloads |
| 5 | **Sequential `getDesigns` → `getDesign` → `loadPreviewData`** | `admissionFormPdfDownloader.js`, `studentIdCardPdfDownloader.js`, `paymentReceiptPdfDownloader.js`, `hallTicketPdfDownloader.js` | `loadAndValidate*DesignAndData` awaits `getDesigns`, then awaits `getDesign`, then awaits `load*PreviewData` | Adds 2–3 sequential network RTTs on cold cache before generation starts | Run `load*PreviewDataFn(id)` in parallel with design lookup via `Promise.all` (preserving all validation checks) |
| 6 | **Redundant `DocumentVerification` write/lookup on reuse** | `backend/src/controllers/documentIssuance.controller.js` (`prepareDocumentIssuance`) | When `prepared.reusedExisting === true`, still calls `prepareIssuanceVerification({ skipQrImage: true })` even though `findReusableIssuedDocument` already verified an `Active` `DocumentVerification` exists | Extra DB read on every repeat download | Reuse the `verificationId` already returned by `findReusableIssuedDocument` |
| 7 | **Extra `GET` + full `DocumentIssuance` read in `storeDocumentIssuancePdf`** | `backend/src/services/documentIssuanceArtifactStorage.service.js` (`storeDocumentIssuancePdf`) | Queries `DocumentIssuance`, queries `previousArtifact`, upserts `DocumentIssuanceArtifact`, then updates `DocumentIssuance` | Extra DB round-trip per first-time upload | Minor: combine/skip `previousArtifact` existence query unless rollback actually triggers |
| 8 | **Large `QRCode.toDataURL` scale** | `backend/src/services/documentVerification.service.js` (`generateDocumentVerificationQrDataUrl`) | `scale: 12` took **84.414 ms median** (P95 93.642 ms) CPU per first-time issuance | Minor compared to network/PDF encoding; blocks event loop briefly under concurrent first-time issuances | Keep as-is unless concurrency profiling shows event-loop pressure (do not degrade QR scannability) |

---

## 7. Server Resource Considerations

- **Memory (RAM):** `multer.memoryStorage()` holds up to 10 MB per concurrent PDF upload. `GET /api/document-issuances/:id/pdf` loads the full `Buffer` from MongoDB into RAM before `res.end()`. Large PNG Certificate PDFs increase peak RAM linearly with concurrent downloads on Render.
- **CPU:** Local measurements show SHA-256 hashing is modest (~22 ms for 5 MB), fingerprinting is modest (~1.3–3.2 ms for typical layouts; ~13.5 ms with a 500 KB embedded image), and QR PNG encoding is **~84 ms** per first-time issuance.
- **Database (MongoDB / Atlas):** Every first-time issuance writes **and immediately re-reads** the full PDF `Buffer` in `documentissuanceartifacts`. Indexes are well-structured for tenant-scoped queries.

---

## 8. Functionality Preservation Checklist (Must Remain Unchanged in Phase 2)

- Existing download and preview experience (single Download PDF button, progress toast, error handling).
- Existing UI and CSS (zero visual/layout changes).
- PDF layout, page dimensions, font fidelity, and scannable QR quality.
- Issuance numbers (`ISS-<TYPE>-<YEAR>-<SEQ>`), atomic counters, and duplicate prevention (`contentReservationKey`, `idempotencyKey`).
- QR code generation, HMAC signing, and public `/verify-document/:token` verification.
- Authentication (`authenticate`, `authorizeRoles("admin")`) and permissions.
- Institute tenant isolation (`req.institute.instituteId` only; never trust frontend `instituteId`).
- Student Portal download and preview behavior (`OfficialDocumentsSection.jsx`, `studentOfficialDocument.service.js`).
- Existing API response contracts and backward compatibility.

---

## 9. Phase 2 Optimization Recommendations (Minimal, Evidence-Backed)

1. **Skip redundant `GET /pdf` immediately after first-time upload** *(Highest ROI, lowest risk)*
   - **Expected reduction:** Eliminates 1 full HTTP round-trip, 1 MongoDB binary read, 1 full SHA-256 verify, and up to 50% of first-time binary network transfer.
   - **Likely files:** `frontend/src/document-studio/core/documentIssuanceOrchestrator.js`
   - **Functional risk:** Low — verify backend response confirms `status === "Issued"`, `storageStatus === "Stored"`, and matching `fileSizeBytes` (and optionally client checksum) before downloading the local `pdfResult.blob`. Retain `GET /pdf` for repeat downloads and reconciliation.
   - **Server impact:** Lowers CPU, RAM, and MongoDB read I/O by half on first-time issuances.
   - **Measurement:** Compare click-to-PDF-ready and total bytes transferred before/after on all 5 document types.

2. **Parallelize design lookup with source preview data loading (4 non-certificate types)**
   - **Expected reduction:** Removes 1–2 sequential RTTs on cold cache.
   - **Likely files:** `admissionFormPdfDownloader.js`, `studentIdCardPdfDownloader.js`, `paymentReceiptPdfDownloader.js`, `hallTicketPdfDownloader.js`
   - **Functional risk:** Low — preserve all existing validation errors and order of assertions.
   - **Server impact:** Neutral (same queries, overlapping RTT).
   - **Measurement:** Cold-cache API waterfall duration in browser DevTools.

3. **Remove duplicate `layout.fabric` from Certificate context response**
   - **Expected reduction:** Cuts `GET /api/certificates/:id/document-studio-context` JSON payload size by ~50%.
   - **Likely files:** `backend/src/controllers/certificateQr.controller.js`, `frontend/src/document-studio/providers/certificatePdfDownloader.js` (verify no other consumer reads `designSnapshot.layout.fabric`).
   - **Functional risk:** Low if API consumers are audited first; preserve contract if external callers rely on it.
   - **Server impact:** Lower serialization CPU and bandwidth.
   - **Measurement:** Response payload bytes and transfer time.

4. **Reuse `verificationId` from `findReusableIssuedDocument` on HTTP 200 reuse**
   - **Expected reduction:** Eliminates 1 redundant `DocumentVerification` DB lookup on every repeat download.
   - **Likely files:** `backend/src/controllers/documentIssuance.controller.js`, `backend/src/services/documentVerification.service.js`
   - **Functional risk:** Very low.
   - **Server impact:** Fewer MongoDB reads on repeat downloads.

5. **Evaluate JPEG `0.89` (with existing lossless PNG QR overlay) for Certificates** *(Requires explicit visual approval)*
   - **Expected reduction:** Likely major PDF byte-size reduction for Certificates, directly speeding up upload, MongoDB storage, and every future download.
   - **Likely files:** `frontend/src/pages/admin/certificate-designs/certificatePdfRenderer.js`
   - **Functional risk:** Medium — must visually verify crispness of certificate typography, borders, seals, and QR scan reliability before changing.
   - **Server impact:** Substantial RAM, MongoDB storage, and bandwidth reduction.
   - **Measurement:** Side-by-side PDF byte sizes, visual inspection, QR scan test, and upload/download timing.

---

## 10. Risks, Limitations, and Unmeasured Areas

- **Unmeasured live timings:** Backend (`:5000`) and Frontend (`:5173`) servers were not running during this audit, so browser click-to-PDF-ready, Fabric canvas render duration, `jsPDF` encoding time, real HTTP API latencies, MongoDB query timings, upload/retrieval transfer times, and actual generated PDF sizes are **NOT MEASURED**.
- **No production data:** Render CPU/memory throttling, MongoDB Atlas network latency, and real institute template sizes (including embedded base64 images) were not tested.
- **Recommended next step before Phase 2 edits:** If an exact end-to-end before/after timing table is desired, run one safe manual baseline capture in browser DevTools (Network + Performance) against a local dev instance with one representative record per document type (both first-time and repeat).

---

## Final Phase 1 Status

- **Status:** **PARTIAL** (Static trace, unit test verification, and pure-CPU backend micro-benchmarks complete; live end-to-end HTTP/browser/DB timings unmeasured because dev servers were not running.)
- **Git Commit Hash:** `3777d6737bc55f328a637598ff975ef263645460`
- **Application Source Code Changed:** **NO**
- **New Deliverable Created:** `EMS_UNIVERSAL_DOCUMENT_STUDIO_PHASE_1_PERFORMANCE_AUDIT_REPORT.md`
- **Stopped after Phase 1:** Awaiting review and approval before implementing Phase 2.
