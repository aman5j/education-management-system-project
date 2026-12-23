import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

import {
  OFFICIAL_DOCUMENT_STATUS_OPTIONS,
  OFFICIAL_DOCUMENT_TYPES,
  OFFICIAL_DOCUMENT_TYPE_OPTIONS,
  buildOfficialDocumentQueryParams,
  formatDocumentDate,
  formatDocumentSize,
  getOfficialDocumentDownloadName,
  getOfficialDocumentId,
  getOfficialDocumentTypeLabel,
  getOfficialStatusMeta,
  isValidPdfBlob,
  sanitizeDownloadFileName,
} from "../src/pages/student/studentDocumentsHelpers.js";

test("official document helpers support all 5 types and eligible statuses only", () => {
  assert.deepEqual(OFFICIAL_DOCUMENT_TYPES, [
    "certificate",
    "studentIdCard",
    "paymentReceipt",
    "admissionForm",
    "hallTicket",
  ]);

  assert.deepEqual(
    OFFICIAL_DOCUMENT_TYPE_OPTIONS.map((item) => item.value),
    [
      "",
      "certificate",
      "studentIdCard",
      "paymentReceipt",
      "admissionForm",
      "hallTicket",
    ]
  );

  assert.deepEqual(
    OFFICIAL_DOCUMENT_STATUS_OPTIONS.map((item) => item.value),
    ["", "Issued", "Superseded", "Revoked"]
  );

  assert.equal(getOfficialDocumentTypeLabel("certificate"), "Certificate");
  assert.equal(getOfficialDocumentTypeLabel("studentIdCard"), "Student ID Card");
  assert.equal(getOfficialDocumentTypeLabel("paymentReceipt"), "Payment Receipt");
  assert.equal(getOfficialDocumentTypeLabel("admissionForm"), "Admission Form");
  assert.equal(getOfficialDocumentTypeLabel("hallTicket"), "Hall Ticket");

  assert.deepEqual(getOfficialStatusMeta("Issued"), {
    label: "Issued",
    tone: "issued",
  });
  assert.deepEqual(getOfficialStatusMeta("Superseded"), {
    label: "Superseded",
    tone: "superseded",
  });
  assert.deepEqual(getOfficialStatusMeta("Revoked"), {
    label: "Revoked",
    tone: "revoked",
  });
});

test("buildOfficialDocumentQueryParams defaults includeHistory=false and strips forged or invalid params", () => {
  assert.deepEqual(buildOfficialDocumentQueryParams(), {
    includeHistory: "false",
  });

  assert.deepEqual(
    buildOfficialDocumentQueryParams({
      documentType: "certificate",
      status: "Issued",
      includeHistory: true,
      studentId: "forged-student-id",
      instituteId: "forged-institute-id",
    }),
    {
      includeHistory: "true",
      documentType: "certificate",
      status: "Issued",
    }
  );

  assert.deepEqual(
    buildOfficialDocumentQueryParams({
      documentType: "unknownType",
      status: "Pending",
      includeHistory: false,
    }),
    {
      includeHistory: "false",
    }
  );

  assert.deepEqual(
    buildOfficialDocumentQueryParams({ status: "Failed" }),
    { includeHistory: "false" }
  );
});

test("blob validation checks actual PDF signature and handles all invalid inputs safely", async () => {
  // Non-Blob inputs
  assert.equal(await isValidPdfBlob(null), false);
  assert.equal(await isValidPdfBlob(undefined), false);
  assert.equal(await isValidPdfBlob("not-a-blob"), false);
  assert.equal(await isValidPdfBlob({ size: 100, type: "application/pdf" }), false);

  // Empty and truncated blobs
  assert.equal(await isValidPdfBlob(new Blob([], { type: "application/pdf" })), false);
  assert.equal(await isValidPdfBlob(new Blob(["%PDF-"], { type: "application/pdf" })), false);

  // Incorrect PDF signature
  assert.equal(
    await isValidPdfBlob(new Blob(["NOT-A-PDF-DATA"], { type: "application/pdf" })),
    false
  );

  // JSON and HTML error response blobs (even if prefixed with %PDF-)
  assert.equal(
    await isValidPdfBlob(new Blob(['{"success":false}'], { type: "application/json" })),
    false
  );
  assert.equal(
    await isValidPdfBlob(new Blob(["<html>error</html>"], { type: "text/html" })),
    false
  );
  assert.equal(
    await isValidPdfBlob(new Blob(["%PDF-1.4 fake json"], { type: "application/json" })),
    false
  );
  assert.equal(
    await isValidPdfBlob(new Blob(["%PDF-1.4 fake text"], { type: "text/plain" })),
    false
  );

  // Valid PDF with application/pdf MIME type
  assert.equal(
    await isValidPdfBlob(new Blob(["%PDF-1.4\n%%EOF"], { type: "application/pdf" })),
    true
  );

  // Valid PDF with empty MIME type (accepted only because signature matches %PDF-)
  assert.equal(
    await isValidPdfBlob(new Blob(["%PDF-1.4\n%%EOF"], { type: "" })),
    true
  );

  // Invalid signature with empty MIME type is rejected
  assert.equal(
    await isValidPdfBlob(new Blob(["PLAIN TEXT CONTENT"], { type: "" })),
    false
  );
});

test("download filename sanitization and formatters handle edge cases safely", () => {

  assert.equal(
    sanitizeDownloadFileName("ISS-CERT-2026-000001.pdf"),
    "ISS-CERT-2026-000001.pdf"
  );
  assert.equal(
    sanitizeDownloadFileName("../../evil\r\nname.pdf"),
    "_.._evil_name.pdf"
  );
  assert.equal(
    sanitizeDownloadFileName("receipt-01"),
    "receipt-01.pdf"
  );
  assert.equal(
    getOfficialDocumentDownloadName({ issuanceNumber: "ISS-HT-2026-000002" }),
    "ISS-HT-2026-000002.pdf"
  );
  assert.equal(
    getOfficialDocumentDownloadName({ fileName: "custom.pdf" }),
    "custom.pdf"
  );
  assert.equal(getOfficialDocumentId({ id: "abc123" }), "abc123");
  assert.equal(getOfficialDocumentId({ _id: "def456" }), "def456");

  assert.equal(formatDocumentSize(0), "");
  assert.equal(formatDocumentSize(512), "512 B");
  assert.equal(formatDocumentSize(2048), "2.0 KB");
  assert.equal(formatDocumentSize(2 * 1024 * 1024), "2.00 MB");
  assert.equal(formatDocumentDate("", "01 Jan 2026"), "01 Jan 2026");
  assert.equal(formatDocumentDate("invalid", ""), "—");
});

test("studentPortalService exposes all 4 official document endpoints safely without client ownership IDs", async () => {
  const src = await fs.readFile(
    path.resolve("src/services/studentPortalService.js"),
    "utf8"
  );

  // Existing uploaded-document endpoints preserved
  assert.match(src, /getMyDocuments\(\)/);
  assert.match(src, /viewMyDocument\(documentId\)/);
  assert.match(src, /downloadMyDocument\(documentId\)/);

  // Four new official document endpoints
  assert.match(src, /getMyOfficialDocuments\(filters = \{\}, options = \{\}\)/);
  assert.match(src, /api\.get\("\/student-portal\/documents\/official"/);
  assert.match(src, /getMyOfficialDocument\(issuanceId\)/);
  assert.match(src, /viewMyOfficialDocument\(issuanceId\)/);
  assert.match(src, /\/student-portal\/documents\/official\/\$\{encodeURIComponent\(\s*issuanceId\s*\)\}\/view/);
  assert.match(src, /downloadMyOfficialDocument\(issuanceId\)/);
  assert.match(src, /\/student-portal\/documents\/official\/\$\{encodeURIComponent\(\s*issuanceId\s*\)\}\/download/);

  // Must not forward client-supplied studentId or instituteId
  const officialSection = src.slice(src.indexOf("getMyOfficialDocuments"));
  assert.doesNotMatch(officialSection, /studentId|instituteId/);
});

test("OfficialDocumentsSection enforces on-demand PDF preview, accessible modal, object URL cleanup, and safe download", async () => {
  const src = await fs.readFile(
    path.resolve("src/components/student/OfficialDocumentsSection.jsx"),
    "utf8"
  );

  // Calls official service methods with cancellation and sequence guard
  assert.match(src, /studentPortalService\.getMyOfficialDocuments/);
  assert.match(src, /studentPortalService\.viewMyOfficialDocument/);
  assert.match(src, /studentPortalService\.downloadMyOfficialDocument/);
  assert.match(src, /new AbortController\(\)/);
  assert.match(src, /requestSeqRef/);

  // No eager prefetch of official PDFs in a useEffect loop
  assert.doesNotMatch(src, /documents\.filter\([\s\S]*viewMyOfficialDocument/);

  // Accessible modal with Escape support and focus management
  assert.match(src, /role="dialog"/);
  assert.match(src, /aria-modal="true"/);
  assert.match(src, /event\.key === "Escape"/);
  assert.match(src, /closeButtonRef\.current/);

  // Object URLs revoked on close and unmount
  assert.match(src, /URL\.revokeObjectURL\(previewUrlRef\.current\)/);
  assert.match(src, /URL\.revokeObjectURL\(objectUrl\)/);
  assert.match(src, /URL\.revokeObjectURL\(url\)/);

  // Uses async PDF signature Blob validation before preview/download and avoids duplicate clicks
  assert.match(src, /await isValidPdfBlob\(blob\)/);
  assert.match(src, /downloadingId === id/);
  assert.match(src, /previewState\.loading/);

  // Does not leak private fields
  assert.doesNotMatch(src, /storageKey|tokenHash|pdfData|sha256Checksum|contentFingerprint/);
});

test("StudentDocuments keeps both tabs separated, fixes preview download bug, and stacks card vertically", async () => {
  const [jsx, css] = await Promise.all([
    fs.readFile(path.resolve("src/pages/student/StudentDocuments.jsx"), "utf8"),
    fs.readFile(path.resolve("src/pages/student/StudentDocuments.css"), "utf8"),
  ]);

  // Two distinct tabs using role="tablist"
  assert.match(jsx, /role="tablist"/);
  assert.match(jsx, /Official Issued Documents/);
  assert.match(jsx, /Institute Uploaded Documents/);
  assert.match(jsx, /<OfficialDocumentsSection\s*\/>/);

  // Uploaded document APIs preserved
  assert.match(jsx, /studentPortalService\.getMyDocuments/);
  assert.match(jsx, /studentPortalService\.viewMyDocument/);
  assert.match(jsx, /studentPortalService\.downloadMyDocument/);

  // Preview fix: openDocument must NOT set link.download
  const openFnStart = jsx.indexOf("const openDocument =");
  const openFnEnd = jsx.indexOf("const downloadDocument =");
  assert.ok(openFnStart !== -1 && openFnEnd > openFnStart);
  const openFnSource = jsx.slice(openFnStart, openFnEnd);
  assert.match(openFnSource, /link\.target = "_blank"/);
  assert.match(openFnSource, /link\.rel = "noopener noreferrer"/);
  assert.doesNotMatch(openFnSource, /link\.download\s*=/);

  // Download function keeps link.download
  const downloadFnSource = jsx.slice(
    openFnEnd,
    jsx.indexOf("const handlePreviewKeyDown =")
  );
  assert.match(downloadFnSource, /link\.download\s*=/);

  // Card layout fixed to vertical column
  const cardRuleMatch = css.match(/\.student-document-card\s*\{([^}]*)\}/);
  assert.ok(cardRuleMatch, "Expected .student-document-card rule in CSS");
  assert.match(cardRuleMatch[1], /display:\s*flex/);
  assert.match(cardRuleMatch[1], /flex-direction:\s*column/);
  assert.match(cardRuleMatch[1], /width:\s*100%/);
  assert.match(cardRuleMatch[1], /min-width:\s*0/);
});

test("navigation restores My Documents after Fees & Payments while keeping My Profile tab and protected route", async () => {
  const [sidebarSrc, profileSrc, appSrc] = await Promise.all([
    fs.readFile(path.resolve("src/layout/StudentSidebar.jsx"), "utf8"),
    fs.readFile(path.resolve("src/pages/student/StudentProfile.jsx"), "utf8"),
    fs.readFile(path.resolve("src/App.jsx"), "utf8"),
  ]);

  const feesIdx = sidebarSrc.indexOf('label: "Fees & Payments"');
  const docsIdx = sidebarSrc.indexOf('label: "My Documents"');
  const examsIdx = sidebarSrc.indexOf('label: "Exams & Results"');

  assert.ok(feesIdx !== -1, "Fees & Payments link missing");
  assert.ok(docsIdx !== -1, "My Documents link missing in sidebar");
  assert.ok(examsIdx !== -1, "Exams & Results link missing");
  assert.ok(
    feesIdx < docsIdx && docsIdx < examsIdx,
    "My Documents must appear immediately after Fees & Payments"
  );

  assert.match(
    sidebarSrc,
    /\{\s*label:\s*"My Documents",\s*icon:\s*FiFileText,\s*path:\s*"\/student\/documents",?\s*\}/
  );

  // Kept inside My Profile
  assert.match(profileSrc, /activeTab === "documents"/);
  assert.match(profileSrc, /<StudentDocuments\s*\/>/);

  // Single protected route in App.jsx inside RoleRoute allowedRoles={[ROLES.STUDENT]}
  const docRouteMatches = appSrc.match(/path="documents"/g);
  assert.equal(docRouteMatches?.length, 1);
  assert.match(
    appSrc,
    /<RoleRoute allowedRoles=\{\[ROLES\.STUDENT\]\}>\s*<StudentLayout \/>\s*<\/RoleRoute>/
  );
});

test("public/_redirects places /api and /uploads proxy rules before SPA fallback", async () => {
  const redirects = await fs.readFile(path.resolve("public/_redirects"), "utf8");
  const apiIdx = redirects.indexOf("/api/*");
  const uploadsIdx = redirects.indexOf("/uploads/*");
  const spaIdx = redirects.indexOf("/* /index.html 200");

  assert.ok(apiIdx !== -1, "Expected /api/* redirect rule");
  assert.ok(uploadsIdx !== -1, "Expected /uploads/* redirect rule");
  assert.ok(spaIdx !== -1, "Expected /* SPA fallback rule");
  assert.ok(apiIdx < spaIdx, "/api/* must appear before /* SPA fallback");
  assert.ok(uploadsIdx < spaIdx, "/uploads/* must appear before /* SPA fallback");
});
