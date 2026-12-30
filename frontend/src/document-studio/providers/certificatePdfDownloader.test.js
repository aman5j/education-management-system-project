import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createCertificateOfficialPdfGenerator } from "./certificatePdfDownloader.js";
import { createDocumentIssuanceOrchestrator } from "../core/documentIssuanceOrchestrator.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC_ROOT = path.resolve(__dirname, "../..");

const SAMPLE_QR_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO8B7x8AAAAASUVORK5CYII=";

const buildPdfBlob = (label = "CERT") =>
  new Blob([`%PDF-1.4\n% ${label}\n%%EOF`], { type: "application/pdf" });

const makeCertificateContext = (overrides = {}) => ({
  certificateId: "65f1a2b3c4d5e6f7a8b90021",
  certificateNo: "ITTS-2026-CERT01",
  verificationCode: "A".repeat(40),
  issueDate: "2026-04-15T00:00:00.000Z",
  design: {
    id: "65f1a2b3c4d5e6f7a8b90031",
    name: "Default Certificate Design",
    orientation: "landscape",
    canvas: { width: 1123, height: 794 },
    version: 2,
    designConfiguration: {
      backgroundColor: "#ffffff",
      fabric: {
        version: "6.7.1",
        objects: [
          {
            type: "i-text",
            left: 100,
            top: 100,
            text: "{{student.name}}",
            dynamicFieldToken: "{{student.name}}",
          },
          {
            type: "ImagePlaceholder",
            left: 900,
            top: 560,
            width: 140,
            height: 140,
            dynamicFieldToken: "{{certificate.qr}}",
            dynamicFieldKind: "image",
          },
        ],
      },
    },
  },
  designSnapshot: {
    documentDesignId: "65f1a2b3c4d5e6f7a8b90031",
    documentType: "certificate",
    designNameSnapshot: "Default Certificate Design",
    designVersion: 2,
    orientation: "landscape",
    canvas: { width: 1123, height: 794 },
  },
  sourceSnapshot: {
    certificateNo: "ITTS-2026-CERT01",
    studentName: "Aarav Sharma",
  },
  tokenValues: {
    "{{student.name}}": "Aarav Sharma",
    "{{certificate.number}}": "ITTS-2026-CERT01",
    "{{certificate.issueDate}}": "2026-04-15T00:00:00.000Z",
    "{{certificate.verificationCode}}": "A".repeat(40),
    "{{certificate.verificationUrl}}": "https://legacy.local/verify-certificate/AAAA",
  },
  ...overrides,
});

test("certificatePdfDownloader preserves original certificate number/issueDate, injects shared verification URL, and rejects revoked certificates", async () => {
  let renderedArgs = null;
  let pdfArgs = null;

  const generator = createCertificateOfficialPdfGenerator({
    getCertificateContextFn: async (id) => ({
      data: { data: makeCertificateContext({ certificateId: id }) },
    }),
    createCanvasElementFn: () => ({ id: "mock-canvas" }),
    renderCertificateFn: async (args) => {
      renderedArgs = args;
      return {
        canvas: { dispose() {} },
        warnings: [],
        qrPlacements: [
          {
            qrDataUrl: SAMPLE_QR_DATA_URL,
            x: 900,
            y: 560,
            width: 140,
            height: 140,
          },
        ],
      };
    },
    createPdfBlobFn: async (args) => {
      pdfArgs = args;
      return buildPdfBlob("CERT_PDF");
    },
    getApiOriginFn: () => "https://api.example.com",
  });

  const context = await generator.prepareOfficialContext("65f1a2b3c4d5e6f7a8b90021");
  assert.equal(context.certificateNo, "ITTS-2026-CERT01");
  assert.equal(context.issueDate, "2026-04-15T00:00:00.000Z");
  assert.equal(context.designSnapshot.documentDesignId, "65f1a2b3c4d5e6f7a8b90031");

  const generated = await generator.generateOfficialPdf({
    recordOrId: "65f1a2b3c4d5e6f7a8b90021",
    preloadedContext: context,
    officialVerification: {
      qrDataUrl: SAMPLE_QR_DATA_URL,
      verificationCode: "ISS-CERT-2026-000001",
      verificationUrl: "https://verify.example.com/verify-document/signed-tok",
    },
  });

  assert.equal(generated.blob instanceof Blob, true);
  assert.equal(generated.fileName, "Certificate-ITTS-2026-CERT01.pdf");
  assert.equal(generated.verificationPreviewOnly, false);
  assert.equal(
    renderedArgs.tokenValues["{{certificate.number}}"],
    "ITTS-2026-CERT01"
  );
  assert.equal(
    renderedArgs.tokenValues["{{certificate.issueDate}}"],
    "2026-04-15T00:00:00.000Z"
  );
  assert.equal(
    renderedArgs.tokenValues["{{certificate.verificationUrl}}"],
    "https://verify.example.com/verify-document/signed-tok"
  );
  assert.equal(
    renderedArgs.tokenValues["{{verification.url}}"],
    "https://verify.example.com/verify-document/signed-tok"
  );
  assert.equal(pdfArgs.qrOverlays.length, 1);

  // Revoked certificate is rejected cleanly.
  const revokedGenerator = createCertificateOfficialPdfGenerator({
    getCertificateContextFn: async () => {
      throw new Error("A revoked certificate cannot be regenerated.");
    },
  });
  await assert.rejects(
    () => revokedGenerator.prepareOfficialContext("65f1a2b3c4d5e6f7a8b90021"),
    /revoked/i
  );
});

test("certificate orchestrator reuses stored PDF on unchanged fingerprint and replaces with latest design on changed fingerprint", async () => {
  let designVersion = 2;
  let fingerprintChanged = false;
  let generateCalls = 0;
  let uploadCalls = 0;
  const downloads = [];
  const reusedBlob = buildPdfBlob("STORED_CERT_V2");
  const replacedBlob = buildPdfBlob("STORED_CERT_V3");

  const generator = createCertificateOfficialPdfGenerator({
    getCertificateContextFn: async (id) => ({
      data: {
        data: makeCertificateContext({
          certificateId: id,
          design: {
            ...makeCertificateContext().design,
            version: designVersion,
          },
          designSnapshot: {
            ...makeCertificateContext().designSnapshot,
            designVersion,
          },
        }),
      },
    }),
    createCanvasElementFn: () => ({ id: "mock-canvas" }),
    renderCertificateFn: async ({ design }) => ({
      canvas: { dispose() {} },
      warnings: [],
      qrPlacements: [],
      renderedVersion: design.version,
    }),
    createPdfBlobFn: async () => {
      generateCalls += 1;
      return buildPdfBlob(`GEN_V${designVersion}`);
    },
    getApiOriginFn: () => "https://api.example.com",
  });

  let issuedCount = 0;
  const orchestrator = createDocumentIssuanceOrchestrator({
    officialGenerators: { certificate: generator },
    async prepareDocumentIssuanceFn() {
      if (issuedCount > 0 && !fingerprintChanged) {
        return {
          data: {
            reusedExisting: true,
            inProgress: false,
            issuance: {
              id: "iss-cert-1",
              issuanceNumber: "ISS-CERT-2026-000001",
              status: "Issued",
              artifact: { storageStatus: "Stored" },
            },
            verification: null,
          },
        };
      }

      const nextId = issuedCount === 0 ? "iss-cert-1" : "iss-cert-2";
      const nextNum =
        issuedCount === 0 ? "ISS-CERT-2026-000001" : "ISS-CERT-2026-000002";
      return {
        data: {
          reusedExisting: false,
          inProgress: false,
          issuance: {
            id: nextId,
            issuanceNumber: nextNum,
            status: "Pending",
            designSnapshot: {
              documentDesignId: "65f1a2b3c4d5e6f7a8b90031",
              designVersion,
            },
          },
          verification: {
            qrDataUrl: SAMPLE_QR_DATA_URL,
            verificationCode: nextNum,
            verificationUrl: `https://verify.example.com/verify-document/${nextId}`,
          },
        },
      };
    },
    async uploadDocumentIssuanceArtifactFn(issuanceId) {
      uploadCalls += 1;
      issuedCount += 1;
      return {
        data: {
          id: issuanceId,
          issuanceNumber:
            issuanceId === "iss-cert-1"
              ? "ISS-CERT-2026-000001"
              : "ISS-CERT-2026-000002",
          status: "Issued",
          artifact: { storageStatus: "Stored" },
        },
      };
    },
    async getDocumentIssuanceByIdFn() {
      return { data: {} };
    },
    async getDocumentIssuancePdfFn(issuanceId) {
      return {
        blob: issuanceId === "iss-cert-1" ? reusedBlob : replacedBlob,
        fileName: `${issuanceId}.pdf`,
        mimeType: "application/pdf",
      };
    },
    async failDocumentIssuanceFn() {},
    downloadPdfBlobFn(blob, baseName) {
      downloads.push({ blob, baseName });
    },
  });

  // 1. First download issues and stores PDF (Optimization A: reuses generated Blob instead of redundant GET).
  const first = await orchestrator.issueOfficialDocument({
    documentType: "certificate",
    recordOrId: "65f1a2b3c4d5e6f7a8b90021",
  });
  assert.equal(first.reusedExisting, false);
  assert.equal(first.storedPdfRetrieved, false);
  assert.equal(generateCalls, 1);
  assert.equal(uploadCalls, 1);
  assert.equal(downloads[0].blob instanceof Blob, true);
  assert.equal(downloads[0].blob.type, "application/pdf");

  // 2. Second download with unchanged fingerprint reuses stored PDF.
  const second = await orchestrator.issueOfficialDocument({
    documentType: "certificate",
    recordOrId: "65f1a2b3c4d5e6f7a8b90021",
  });
  assert.equal(second.reusedExisting, true);
  assert.equal(generateCalls, 1);
  assert.equal(uploadCalls, 1);
  assert.equal(downloads[1].blob, reusedBlob);

  // 3. Edited default CertificateDesign (version 3) creates replacement PDF.
  designVersion = 3;
  fingerprintChanged = true;
  const third = await orchestrator.issueOfficialDocument({
    documentType: "certificate",
    recordOrId: "65f1a2b3c4d5e6f7a8b90021",
  });
  assert.equal(third.reusedExisting, false);
  assert.equal(third.storedPdfRetrieved, false);
  assert.equal(third.issuance.id, "iss-cert-2");
  assert.equal(generateCalls, 2);
  assert.equal(uploadCalls, 2);
  assert.equal(downloads[2].blob instanceof Blob, true);
  assert.equal(downloads[2].blob.type, "application/pdf");
});

test("Certificates.jsx, officialIssuanceUiAction.js, and issueOfficialDocumentFromDocumentStudio.js wire certificate shared issuance without breaking Generate Certificate", () => {
  const readRel = (relPath) =>
    fs.readFileSync(path.join(FRONTEND_SRC_ROOT, relPath), "utf8");

  const certificates = readRel("pages/admin/certificates/Certificates.jsx");
  assert.equal(certificates.includes("runOfficialIssuanceAction"), true);
  assert.equal(certificates.includes('documentType: "certificate"'), true);
  assert.equal(certificates.includes("recordOrId: certificate._id"), true);
  // Row view (PDF), card/grid view (Open PDF), and details modal (Open Certificate PDF) all invoke handleDownloadOfficialPdf
  const downloadCalls = certificates.match(/handleDownloadOfficialPdf\(/g) || [];
  assert.equal(downloadCalls.length >= 3, true);
  assert.equal(certificates.includes('status === "Revoked"'), true);
  assert.equal(certificates.includes('status !== "Revoked"'), true);
  assert.equal(certificates.includes("getCertificatePdf"), false);
  assert.equal(certificates.includes("CertificateIssueAction"), true);

  const certIssue = readRel("pages/admin/certificates/CertificateIssueAction.jsx");
  assert.equal(certIssue.includes("reserveCertificateGeneration"), true);
  assert.equal(certIssue.includes("finalizeCertificatePdf"), true);

  const uiAction = readRel("utils/officialIssuanceUiAction.js");
  assert.equal(uiAction.includes('certificate: "Certificate"'), true);

  const entry = readRel("utils/issueOfficialDocumentFromDocumentStudio.js");
  assert.equal(
    entry.includes("certificate: createCertificateOfficialPdfGenerator("),
    true
  );
  assert.equal(
    entry.includes("certificateService.getDocumentStudioContext"),
    true
  );
});
