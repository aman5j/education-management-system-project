import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import {
  getCertificatePdfMetadata,
  MAX_CERTIFICATE_PDF_SIZE,
  validateCertificatePdfBuffer,
} from "../src/services/certificatePdfStorage.service.js";

const makePdf = (size = 256) => {
  const buffer = Buffer.alloc(size, 0x20);
  buffer.write("%PDF-1.7", 0, "ascii");
  buffer.write("%%EOF", size - 5, "ascii");
  return buffer;
};

test("certificate PDF validator accepts complete PDF binary and returns SHA-256 metadata", () => {
  const buffer = makePdf();
  assert.equal(validateCertificatePdfBuffer(buffer), buffer);
  assert.deepEqual(getCertificatePdfMetadata(buffer), {
    checksum: createHash("sha256").update(buffer).digest("hex"),
    size: buffer.length,
    contentType: "application/pdf",
  });
});

test("certificate PDF validator rejects malformed PDF content", () => {
  assert.throws(() => validateCertificatePdfBuffer(Buffer.from("not a pdf")), {
    statusCode: 400,
  });
  const incomplete = makePdf();
  incomplete.fill(0x20, incomplete.length - 5);
  assert.throws(() => validateCertificatePdfBuffer(incomplete), {
    statusCode: 400,
  });
});

test("certificate PDF validator rejects files above 10 MB with HTTP 413", () => {
  const oversized = makePdf(MAX_CERTIFICATE_PDF_SIZE + 1);
  assert.throws(() => validateCertificatePdfBuffer(oversized), {
    statusCode: 413,
  });
});
