
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";

import { createHash, randomUUID } from "crypto";

const REQUIRED_ENV = [
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET_NAME",
];

let client;

const getConfig = () => {
  const missing = REQUIRED_ENV.filter(
    (key) => !String(process.env[key] || "").trim()
  );

  if (missing.length) {
    throw new Error(
      `Certificate storage configuration is incomplete. Missing: ${missing.join(", ")}`
    );
  }

  const endpoint =
    process.env.R2_ENDPOINT ||
    `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

  return {
    endpoint,
    bucket: process.env.R2_BUCKET_NAME,
    region: "auto",
  };
};

const getClient = () => {
  if (client) return client;

  const config = getConfig();

  client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
    maxAttempts: 3,
  });

  return client;
};

const getBucket = () => getConfig().bucket;

const safeSegment = (value, label) => {
  const segment = String(value || "").trim();

  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(segment)) {
    throw new Error(`Invalid ${label} for certificate storage.`);
  }

  return segment;
};

const makeObjectKey = ({
  instituteId,
  certificateNo,
}) => {
  const institute = safeSegment(instituteId, "institute ID");
  const certificate = safeSegment(certificateNo, "certificate number");

  return [
    "certificates",
    institute,
    `${certificate}-${randomUUID()}.pdf`,
  ].join("/");
};

const validatePdfBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer)) {
    throw new Error("Certificate PDF must be a Buffer.");
  }

  if (buffer.length < 100) {
    throw new Error("Certificate PDF is empty or incomplete.");
  }

  if (buffer.length > 25 * 1024 * 1024) {
    throw new Error("Certificate PDF exceeds the 25 MB limit.");
  }

  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Generated file is not a valid PDF.");
  }

  const tail = buffer.subarray(
    Math.max(0, buffer.length - 2048)
  ).toString("latin1");

  if (!tail.includes("%%EOF")) {
    throw new Error("PDF file is incomplete: EOF marker is missing.");
  }
};

export const uploadCertificatePdf = async ({
  instituteId,
  certificateNo,
  buffer,
}) => {
  validatePdfBuffer(buffer);

  const config = getConfig();
  const objectKey = makeObjectKey({
    instituteId,
    certificateNo,
  });

  const checksum = createHash("sha256")
    .update(buffer)
    .digest("hex");

  await getClient().send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
      Body: buffer,
      ContentLength: buffer.length,
      ContentType: "application/pdf",
      CacheControl: "private, no-store",
      Metadata: {
        instituteid: String(instituteId),
        certificateno: String(certificateNo),
        sha256: checksum,
      },
    //   ServerSideEncryption: "AES256",
    })
  );

  return {
    objectKey,
    checksum,
    size: buffer.length,
    contentType: "application/pdf",
  };
};

export const getCertificatePdfObject = async (objectKey) => {
  if (
    typeof objectKey !== "string" ||
    !objectKey.startsWith("certificates/") ||
    objectKey.includes("..") ||
    objectKey.includes("\\")
  ) {
    throw new Error("Invalid certificate storage key.");
  }

  const config = getConfig();

  return getClient().send(
    new GetObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
    })
  );
};

export const getCertificatePdfMetadata = async (objectKey) => {
  if (
    typeof objectKey !== "string" ||
    !objectKey.startsWith("certificates/") ||
    objectKey.includes("..") ||
    objectKey.includes("\\")
  ) {
    throw new Error("Invalid certificate storage key.");
  }

  const config = getConfig();

  return getClient().send(
    new HeadObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
    })
  );
};

export const deleteCertificatePdfObject = async (objectKey) => {
  if (!objectKey) return;

  if (
    typeof objectKey !== "string" ||
    !objectKey.startsWith("certificates/") ||
    objectKey.includes("..") ||
    objectKey.includes("\\")
  ) {
    throw new Error("Invalid certificate storage key.");
  }

  const config = getConfig();

  await getClient().send(
    new DeleteObjectCommand({
      Bucket: config.bucket,
      Key: objectKey,
    })
  );
};

export const resetCertificateStorageClient = () => {
  client = undefined;
};
