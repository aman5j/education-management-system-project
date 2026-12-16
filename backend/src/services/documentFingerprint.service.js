import { createHash } from "crypto";
import mongoose from "mongoose";

export const DOCUMENT_FINGERPRINT_VERSION = 1;

export const FINGERPRINT_DOCUMENT_TYPES = Object.freeze([
  "certificate",
  "paymentReceipt",
  "admissionForm",
  "studentIdCard",
  "hallTicket",
]);

const OBJECT_ID_HEX_PATTERN = /^[a-f0-9]{24}$/i;
const IGNORED_MONGODB_KEYS = new Set(["__v", "$__", "isNew"]);

const compareCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const isObjectIdInstance = (value) => {
  if (!value || typeof value !== "object") return false;
  if (value instanceof mongoose.Types.ObjectId) return true;
  if (value._bsontype === "ObjectId" || value._bsontype === "ObjectID") {
    return true;
  }
  if (typeof value.toHexString === "function") {
    try {
      return OBJECT_ID_HEX_PATTERN.test(String(value.toHexString()));
    } catch {
      return false;
    }
  }
  return false;
};

const extractObjectIdHex = (value) => {
  if (!value) return "";

  if (typeof value === "string") {
    const trimmed = value.trim();
    return OBJECT_ID_HEX_PATTERN.test(trimmed) ? trimmed.toLowerCase() : "";
  }

  if (isObjectIdInstance(value)) {
    return String(value.toHexString()).trim().toLowerCase();
  }

  return "";
};

const normalizeObjectIdOrThrow = (value, fieldLabel) => {
  const hex = extractObjectIdHex(value);
  if (!hex || !mongoose.isValidObjectId(hex)) {
    throw new Error(`Valid ${fieldLabel} ObjectId is required for fingerprinting.`);
  }
  return hex;
};

const isPlainOrUnwrappedObject = (value) =>
  value !== null && typeof value === "object";

const unwrapMongooseLikeObject = (value) => {
  if (
    value &&
    typeof value === "object" &&
    value.$__ &&
    typeof value.toObject === "function"
  ) {
    return value.toObject({ getters: false, virtuals: false });
  }
  return value;
};

const canonicalizeInternal = (value, seen) => {
  if (value === null) return null;

  const valueType = typeof value;

  if (valueType === "undefined" || valueType === "function" || valueType === "symbol") {
    return undefined;
  }

  if (valueType === "boolean") {
    return value;
  }

  if (valueType === "string") {
    // Normalize Unicode cleanly while preserving intentional Fabric whitespace.
    return value.normalize("NFC");
  }

  if (valueType === "number") {
    if (Number.isNaN(value)) {
      return { __nonFiniteNumber: "NaN" };
    }
    if (value === Number.POSITIVE_INFINITY) {
      return { __nonFiniteNumber: "Infinity" };
    }
    if (value === Number.NEGATIVE_INFINITY) {
      return { __nonFiniteNumber: "-Infinity" };
    }
    if (Object.is(value, -0)) {
      return 0;
    }
    return value;
  }

  if (valueType === "bigint") {
    return { __bigint: value.toString() };
  }

  if (
    value instanceof Date ||
    Object.prototype.toString.call(value) === "[object Date]"
  ) {
    return Number.isNaN(value.getTime())
      ? { __invalidDate: true }
      : value.toISOString();
  }

  if (isObjectIdInstance(value)) {
    return String(value.toHexString()).toLowerCase();
  }

  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
    const buf = Buffer.isBuffer(value)
      ? value
      : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    return { __binaryBase64: buf.toString("base64") };
  }

  if (seen.has(value)) {
    throw new TypeError(
      "Circular reference detected during fingerprint canonicalization."
    );
  }

  seen.add(value);

  try {
    if (Array.isArray(value)) {
      return value.map((item) => {
        const canonicalItem = canonicalizeInternal(item, seen);
        return canonicalItem === undefined ? null : canonicalItem;
      });
    }

    if (value instanceof Map) {
      const entries = [];
      for (const [entryKey, entryValue] of value.entries()) {
        const canonicalKey = canonicalizeInternal(entryKey, seen);
        const canonicalVal = canonicalizeInternal(entryValue, seen);
        entries.push([
          canonicalKey === undefined ? null : canonicalKey,
          canonicalVal === undefined ? null : canonicalVal,
        ]);
      }
      entries.sort(([keyA], [keyB]) =>
        compareCodePoint(JSON.stringify(keyA), JSON.stringify(keyB))
      );
      return { __mapEntries: entries };
    }

    if (value instanceof Set) {
      const items = [];
      for (const item of value.values()) {
        const canonicalItem = canonicalizeInternal(item, seen);
        items.push(canonicalItem === undefined ? null : canonicalItem);
      }
      items.sort((a, b) =>
        compareCodePoint(JSON.stringify(a), JSON.stringify(b))
      );
      return { __setValues: items };
    }

    const sourceObj = unwrapMongooseLikeObject(value);
    const sortedKeys = Object.keys(sourceObj).sort((a, b) =>
      compareCodePoint(a.normalize("NFC"), b.normalize("NFC"))
    );

    const normalized = {};

    for (const rawKey of sortedKeys) {
      if (IGNORED_MONGODB_KEYS.has(rawKey)) {
        continue;
      }

      const rawValue = sourceObj[rawKey];
      const canonicalValue = canonicalizeInternal(rawValue, seen);

      if (canonicalValue === undefined) {
        continue;
      }

      const normalizedKey = rawKey.normalize("NFC");
      if (Object.prototype.hasOwnProperty.call(normalized, normalizedKey)) {
        throw new Error(
          `Duplicate key "${normalizedKey}" detected after NFC normalization.`
        );
      }
      normalized[normalizedKey] = canonicalValue;
    }

    return normalized;
  } finally {
    seen.delete(value);
  }
};

export const canonicalizeFingerprintValue = (value) =>
  canonicalizeInternal(value, new WeakSet());

export const stableStringify = (value) => {
  const canonical = canonicalizeFingerprintValue(value);
  return JSON.stringify(canonical === undefined ? null : canonical);
};

export const createSha256Hash = (value) => {
  const serialized =
    typeof value === "string" ? value.normalize("NFC") : stableStringify(value);

  return createHash("sha256").update(serialized, "utf8").digest("hex");
};

export const computeSourceDataHash = (sourceData) => {
  if (!isPlainOrUnwrappedObject(sourceData) || Array.isArray(sourceData)) {
    throw new Error("A valid sourceData object is required to compute source hash.");
  }

  const canonicalSource = canonicalizeFingerprintValue(sourceData);
  return createSha256Hash(canonicalSource);
};

export const computeDesignContentHash = (designData) => {
  if (!isPlainOrUnwrappedObject(designData) || Array.isArray(designData)) {
    throw new Error("A valid designData object is required to compute design hash.");
  }

  const rawDesign = unwrapMongooseLikeObject(designData);
  const rawDesignId =
    rawDesign.documentDesignId ?? rawDesign.id ?? rawDesign._id ?? null;

  const normalizedDesignId = rawDesignId
    ? normalizeObjectIdOrThrow(rawDesignId, "documentDesignId")
    : null;

  const rawVersion = rawDesign.designVersion ?? rawDesign.version ?? null;
  const parsedVersion =
    rawVersion === null || rawVersion === undefined || rawVersion === ""
      ? null
      : Number(rawVersion);

  if (
    parsedVersion !== null &&
    (!Number.isInteger(parsedVersion) || parsedVersion < 1)
  ) {
    throw new Error("designVersion must be a positive integer when provided.");
  }

  if (typeof rawDesign.isDefault !== "boolean") {
    throw new Error("designData.isDefault must be a strict boolean.");
  }

  const canvasWidth = Number(rawDesign.canvas?.width);
  const canvasHeight = Number(rawDesign.canvas?.height);

  if (
    !rawDesign.canvas ||
    typeof rawDesign.canvas !== "object" ||
    Array.isArray(rawDesign.canvas) ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth < 100 ||
    canvasWidth > 5000 ||
    canvasHeight < 100 ||
    canvasHeight > 5000
  ) {
    throw new Error(
      "designData.canvas must define finite dimensions between 100 and 5000."
    );
  }

  if (!isPlainOrUnwrappedObject(rawDesign.layout) || Array.isArray(rawDesign.layout)) {
    throw new Error("designData.layout must be a valid layout object.");
  }

  const canonicalDesignPayload = {
    documentDesignId: normalizedDesignId,
    documentType:
      typeof rawDesign.documentType === "string"
        ? rawDesign.documentType.normalize("NFC")
        : "",
    designVersion: parsedVersion,
    status:
      typeof rawDesign.status === "string"
        ? rawDesign.status.normalize("NFC")
        : "",
    isDefault: rawDesign.isDefault,
    orientation:
      typeof rawDesign.orientation === "string"
        ? rawDesign.orientation.normalize("NFC")
        : "",
    canvas: {
      width: Object.is(canvasWidth, -0) ? 0 : canvasWidth,
      height: Object.is(canvasHeight, -0) ? 0 : canvasHeight,
    },
    layout: canonicalizeFingerprintValue(rawDesign.layout),
  };

  return createSha256Hash(canonicalDesignPayload);
};

export const computeDocumentContentFingerprint = ({
  documentType,
  sourceRecordId,
  sourceData,
  designData,
} = {}) => {
  if (
    typeof documentType !== "string" ||
    !FINGERPRINT_DOCUMENT_TYPES.includes(documentType)
  ) {
    throw new Error(
      `Unsupported documentType "${String(
        documentType || ""
      )}" for content fingerprinting.`
    );
  }

  const normalizedSourceRecordId = normalizeObjectIdOrThrow(
    sourceRecordId,
    "sourceRecordId"
  );

  if (
    designData?.documentType &&
    String(designData.documentType) !== documentType
  ) {
    throw new Error(
      `Design documentType "${designData.documentType}" does not match target documentType "${documentType}".`
    );
  }

  const sourceDataHash = computeSourceDataHash(sourceData);
  const designContentHash = computeDesignContentHash({
    ...unwrapMongooseLikeObject(designData),
    documentType: designData?.documentType || documentType,
  });

  const fingerprintEnvelope = {
    fingerprintVersion: DOCUMENT_FINGERPRINT_VERSION,
    documentType,
    sourceRecordId: normalizedSourceRecordId,
    sourceDataHash,
    designContentHash,
  };

  const contentFingerprint = createSha256Hash(fingerprintEnvelope);

  return {
    fingerprintVersion: DOCUMENT_FINGERPRINT_VERSION,
    contentFingerprint,
    sourceDataHash,
    designContentHash,
    documentType,
    sourceRecordId: normalizedSourceRecordId,
  };
};

export default {
  DOCUMENT_FINGERPRINT_VERSION,
  FINGERPRINT_DOCUMENT_TYPES,
  canonicalizeFingerprintValue,
  stableStringify,
  createSha256Hash,
  computeSourceDataHash,
  computeDesignContentHash,
  computeDocumentContentFingerprint,
};
