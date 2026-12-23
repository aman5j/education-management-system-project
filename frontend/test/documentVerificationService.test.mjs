import assert from "node:assert/strict";
import test from "node:test";

import {
  getCertificateRollNumberLookupEndpoint,
  getIssuanceNumberLookupEndpoint,
  getDocumentVerificationEndpoint,
  lookupCertificatesByRollNumber,
  lookupPublicDocumentByIssuanceNumber,
  verifyPublicDocument,
} from "../src/services/documentVerificationService.js";

const createJsonResponse = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  async json() {
    return body;
  },
});

test("endpoint builders use by-issuance-number and preserve roll-number and QR routes", () => {
  assert.match(
    getCertificateRollNumberLookupEndpoint(),
    /\/api\/public\/document-verification\/lookup\/certificates-by-roll-number$/
  );
  assert.match(
    getIssuanceNumberLookupEndpoint(),
    /\/api\/public\/document-verification\/lookup\/by-issuance-number$/
  );
  assert.match(
    getDocumentVerificationEndpoint("v1.abc.def.sig"),
    /\/api\/public\/document-verification\/verify\/v1\.abc\.def\.sig$/
  );
});

test("lookupCertificatesByRollNumber sends POST with rollNumber only and no instituteId", async () => {
  let capturedUrl = "";
  let capturedOptions = null;

  const result = await lookupCertificatesByRollNumber("  0936CS20101890  ", {
    fetchImpl: async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return createJsonResponse(200, {
        success: true,
        data: {
          state: "RESULTS_FOUND",
          message:
            "Matching certificates were checked against official institute issuance records.",
          certificates: [
            {
              valid: true,
              state: "VERIFIED",
              documentType: "certificate",
              documentNumber: "CERT-001",
              issuanceNumber: "ISS-CERT-2026-000005",
              issueDate: "2026-01-15T00:00:00.000Z",
              certificateType: "COURSE_COMPLETION",
              documentStatus: "Issued",
              _id: "internal-db-id",
              sha256Checksum: "secret-checksum",
              pdfPath: "/private/path.pdf",
              summary: {
                studentName: "Aarav Patel",
                courseName: "Full Stack JS",
                result: "Pass",
              },
              message: "Verified 1",
            },
            {
              valid: false,
              state: "REVOKED",
              documentNumber: "CERT-REV",
            },
          ],
        },
      });
    },
  });

  assert.match(capturedUrl, /\/lookup\/certificates-by-roll-number$/);
  assert.equal(capturedOptions.method, "POST");
  assert.equal(capturedOptions.credentials, "omit");
  assert.deepEqual(JSON.parse(capturedOptions.body), {
    rollNumber: "0936CS20101890",
  });
  assert.equal(result.state, "VERIFIED");
  assert.equal(result.valid, true);
  assert.equal(result.certificates.length, 1);
  assert.equal(result.certificates[0].issuanceNumber, "ISS-CERT-2026-000005");
  assert.equal("_id" in result.certificates[0], false);
  assert.equal("sha256Checksum" in result.certificates[0], false);
  assert.equal("pdfPath" in result.certificates[0], false);
});

test("lookupCertificatesByRollNumber handles NOT_FOUND, validation, institute errors, 429, 500, and network failure", async () => {
  const emptyResult = await lookupCertificatesByRollNumber("   ");
  assert.equal(emptyResult.state, "INVALID");
  assert.equal(emptyResult.valid, false);

  const tooLong = await lookupCertificatesByRollNumber("x".repeat(121));
  assert.equal(tooLong.state, "INVALID");

  const notFound = await lookupCertificatesByRollNumber("NO-MATCH", {
    fetchImpl: async () =>
      createJsonResponse(200, {
        success: true,
        data: {
          state: "NOT_FOUND",
          certificates: [],
          message: "No officially issued certificates found.",
        },
      }),
  });
  assert.equal(notFound.state, "NOT_FOUND");
  assert.deepEqual(notFound.certificates, []);

  const missingInstitute = await lookupCertificatesByRollNumber("ROLL-1", {
    fetchImpl: async () =>
      createJsonResponse(404, {
        success: false,
        message: "The issuing institute could not be resolved for this verification request.",
      }),
  });
  assert.equal(missingInstitute.state, "NOT_FOUND");
  assert.equal(missingInstitute.statusCode, 404);

  const rateLimited = await lookupCertificatesByRollNumber("ROLL-1", {
    fetchImpl: async () =>
      createJsonResponse(429, {
        success: false,
        message: "Too many certificate lookup attempts. Please try again later.",
      }),
  });
  assert.equal(rateLimited.state, "NETWORK_ERROR");
  assert.equal(rateLimited.statusCode, 429);

  const serverError = await lookupCertificatesByRollNumber("ROLL-1", {
    fetchImpl: async () =>
      createJsonResponse(500, {
        success: false,
        message: "MongoServerError: internal stack",
      }),
  });
  assert.equal(serverError.state, "NETWORK_ERROR");
  assert.equal(serverError.statusCode, 500);
  assert.doesNotMatch(serverError.message, /MongoServerError/i);

  const networkError = await lookupCertificatesByRollNumber("ROLL-1", {
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    },
  });
  assert.equal(networkError.state, "NETWORK_ERROR");
});

test("lookupPublicDocumentByIssuanceNumber sends issuanceNumber only for all 5 document types and never sends documentNumber or instituteId", async () => {
  const cases = [
    ["certificate", "ISS-CERT-2026-000005"],
    ["studentIdCard", "ISS-IDC-2026-000022"],
    ["paymentReceipt", "ISS-RCPT-2026-000022"],
    ["admissionForm", "ISS-ADM-2026-000022"],
    ["hallTicket", "ISS-HT-2026-000006"],
  ];

  for (const [documentType, issuanceNumber] of cases) {
    let capturedUrl = "";
    let capturedBody = null;
    const res = await lookupPublicDocumentByIssuanceNumber(
      {
        documentType,
        issuanceNumber: `  ${issuanceNumber}  `,
      },
      {
        fetchImpl: async (url, options) => {
          capturedUrl = url;
          capturedBody = JSON.parse(options.body);
          assert.equal(options.method, "POST");
          assert.equal(options.credentials, "omit");
          return createJsonResponse(200, {
            success: true,
            data: {
              valid: true,
              state: "VERIFIED",
              documentType,
              documentNumber: `DOC-${documentType}`,
              issuanceNumber,
              documentStatus: "Issued",
              issueDate: "2026-03-01T00:00:00.000Z",
              institute: { name: "Test Institute", logoUrl: "/uploads/logo.png" },
              summary: {
                studentName: "Priya Sharma",
                rollNo: "R-2026",
                amount: documentType === "paymentReceipt" ? 1500 : undefined,
              },
              internalToken: "must-strip",
              _id: "must-strip",
            },
          });
        },
      }
    );

    assert.match(capturedUrl, /\/lookup\/by-issuance-number$/);
    assert.deepEqual(capturedBody, { documentType, issuanceNumber });
    assert.equal("documentNumber" in capturedBody, false);
    assert.equal("instituteId" in capturedBody, false);
    assert.equal(res.state, "VERIFIED");
    assert.equal(res.valid, true);
    assert.equal(res.document.documentType, documentType);
    assert.equal(res.document.issuanceNumber, issuanceNumber);
    assert.equal("_id" in res.document, false);
    assert.equal("internalToken" in res.document, false);
    if (documentType === "paymentReceipt") {
      assert.equal(res.document.summary.amount, 1500);
    } else {
      assert.equal("amount" in res.document.summary, false);
    }
  }
});

test("lookupPublicDocumentByIssuanceNumber validates input and handles SUPERSEDED, REVOKED, PENDING, INVALID, NOT_FOUND", async () => {
  const missingIssuance = await lookupPublicDocumentByIssuanceNumber({
    documentType: "studentIdCard",
    issuanceNumber: "   ",
  });
  assert.equal(missingIssuance.state, "INVALID");
  assert.equal(missingIssuance.valid, false);

  const superseded = await lookupPublicDocumentByIssuanceNumber(
    { documentType: "certificate", issuanceNumber: "ISS-CERT-2026-000003" },
    {
      fetchImpl: async () =>
        createJsonResponse(200, {
          success: true,
          data: {
            valid: false,
            state: "SUPERSEDED",
            documentType: "certificate",
            documentNumber: "CERT-1",
            issuanceNumber: "ISS-CERT-2026-000003",
            documentStatus: "Superseded",
            supersededAt: "2026-03-05T00:00:00.000Z",
            institute: { name: "Demo Institute" },
            message: "Superseded copy.",
          },
        }),
    }
  );
  assert.equal(superseded.state, "SUPERSEDED");
  assert.equal(superseded.valid, false);
  assert.equal(superseded.document.supersededAt, "2026-03-05T00:00:00.000Z");

  const revoked = await lookupPublicDocumentByIssuanceNumber(
    { documentType: "hallTicket", issuanceNumber: "ISS-HT-REV" },
    {
      fetchImpl: async () =>
        createJsonResponse(200, {
          success: true,
          data: {
            valid: false,
            state: "REVOKED",
            documentType: "hallTicket",
            documentNumber: "HT-9",
            issuanceNumber: "ISS-HT-REV",
            documentStatus: "Revoked",
            revokedAt: "2026-03-06T00:00:00.000Z",
            institute: { name: "Demo Institute" },
            message: "Cancelled hall ticket.",
          },
        }),
    }
  );
  assert.equal(revoked.state, "REVOKED");
  assert.equal(revoked.valid, false);
  assert.equal(revoked.document.revokedAt, "2026-03-06T00:00:00.000Z");

  const pending = await lookupPublicDocumentByIssuanceNumber(
    { documentType: "admissionForm", issuanceNumber: "ISS-ADM-PEND" },
    {
      fetchImpl: async () =>
        createJsonResponse(200, {
          success: true,
          data: {
            valid: false,
            state: "PENDING",
            documentType: "admissionForm",
            issuanceNumber: "ISS-ADM-PEND",
            documentStatus: "Pending",
            institute: { name: "Demo Institute" },
            message: "Pending finalization.",
          },
        }),
    }
  );
  assert.equal(pending.state, "PENDING");
  assert.equal(pending.valid, false);

  const notFound = await lookupPublicDocumentByIssuanceNumber(
    { documentType: "studentIdCard", issuanceNumber: "0936CS20101890" },
    {
      fetchImpl: async () =>
        createJsonResponse(200, {
          success: true,
          data: {
            valid: false,
            state: "NOT_FOUND",
            message:
              "No matching official document issuance was found for the selected document type.",
          },
        }),
    }
  );
  assert.equal(notFound.state, "NOT_FOUND");
  assert.equal(notFound.valid, false);

  const badType = await lookupPublicDocumentByIssuanceNumber({
    documentType: "unknownType",
    issuanceNumber: "ISS-123",
  });
  assert.equal(badType.state, "INVALID");
});

test("lookup aborts propagate AbortError cleanly", async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    lookupCertificatesByRollNumber("0936CS20101890", {
      signal: controller.signal,
      fetchImpl: async (_url, { signal }) => {
        if (signal.aborted) {
          const err = new Error("Aborted");
          err.name = "AbortError";
          throw err;
        }
        return createJsonResponse(200, {});
      },
    }),
    (err) => err.name === "AbortError"
  );
});

test("existing verifyPublicDocument QR flow remains intact", async () => {
  const result = await verifyPublicDocument("v1.test.token.sig", {
    fetchImpl: async (url, options) => {
      assert.equal(options.method, "GET");
      assert.equal(options.credentials, "omit");
      assert.match(url, /\/verify\/v1\.test\.token\.sig$/);
      return createJsonResponse(200, {
        success: true,
        data: {
          valid: true,
          state: "VERIFIED",
          documentType: "certificate",
          documentNumber: "CERT-QR",
          issuanceNumber: "ISS-QR",
          documentStatus: "Issued",
          institute: { name: "QR Institute" },
          summary: { studentName: "QR Student" },
        },
      });
    },
  });

  assert.equal(result.state, "VERIFIED");
  assert.equal(result.valid, true);
  assert.equal(result.document.documentNumber, "CERT-QR");
});
