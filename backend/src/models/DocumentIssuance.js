import mongoose from "mongoose";

const { Schema } = mongoose;

export const ISSUANCE_DOCUMENT_TYPES = Object.freeze([
  "certificate",
  "paymentReceipt",
  "admissionForm",
  "studentIdCard",
  "hallTicket",
]);

export const ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL = Object.freeze({
  certificate: "Certificate",
  paymentReceipt: "Payment",
  admissionForm: "StudentAdmission",
  studentIdCard: "StudentAdmission",
  hallTicket: "HallTicket",
});

export const ISSUANCE_SOURCE_MODELS = Object.freeze([
  "Certificate",
  "Payment",
  "StudentAdmission",
  "HallTicket",
]);

export const ISSUANCE_STATUSES = Object.freeze([
  "Pending",
  "Issued",
  "Failed",
  "Revoked",
  "Superseded",
]);

export const ALLOWED_ISSUANCE_TRANSITIONS = Object.freeze({
  Pending: ["Issued", "Failed"],
  Issued: ["Revoked", "Superseded"],
  Failed: [],
  Revoked: [],
  Superseded: [],
});

export const ISSUANCE_STORAGE_PROVIDERS = Object.freeze([
  "none",
  "mongodb_binary",
  "mongodb_gridfs",
  "private_local",
  "r2_private",
  "s3_private",
]);

export const ISSUANCE_STORAGE_STATUSES = Object.freeze([
  "NotStored",
  "PendingUpload",
  "Stored",
  "Failed",
  "Deleted",
]);

export const ISSUANCE_DESIGN_SOURCES = Object.freeze([
  "documentDesign",
  "certificateDesign",
  "legacy",
  "unknown",
]);

const designSnapshotSchema = new Schema(
  {
    documentDesignId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    designSource: {
      type: String,
      enum: ISSUANCE_DESIGN_SOURCES,
      default: "documentDesign",
    },
    designNameSnapshot: {
      type: String,
      trim: true,
      default: "",
      maxlength: 150,
    },
    designVersion: {
      type: Number,
      min: 1,
      default: null,
    },
    orientation: {
      type: String,
      enum: ["portrait", "landscape", ""],
      default: "",
    },
    canvas: {
      width: {
        type: Number,
        min: 100,
        max: 5000,
        default: null,
      },
      height: {
        type: Number,
        min: 100,
        max: 5000,
        default: null,
      },
    },
    rendererVersion: {
      type: String,
      trim: true,
      default: "",
      maxlength: 64,
    },
  },
  { _id: false }
);

const sourceSnapshotSchema = new Schema(
  {
    recipientName: {
      type: String,
      trim: true,
      default: "",
      maxlength: 160,
    },
    recipientCode: {
      type: String,
      trim: true,
      default: "",
      maxlength: 80,
    },
    documentNumber: {
      type: String,
      trim: true,
      default: "",
      maxlength: 120,
    },
    courseTitle: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },
    instituteName: {
      type: String,
      trim: true,
      default: "",
      maxlength: 160,
    },
    issuedDateLabel: {
      type: String,
      trim: true,
      default: "",
      maxlength: 60,
    },
    extraSummary: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },
  },
  { _id: false }
);

const artifactMetadataSchema = new Schema(
  {
    storageProvider: {
      type: String,
      enum: ISSUANCE_STORAGE_PROVIDERS,
      default: "none",
    },
    // Private storage reference; never returned by default queries or public/standard DTOs.
    storageKey: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
      select: false,
    },
    mimeType: {
      type: String,
      trim: true,
      default: "application/pdf",
      maxlength: 100,
    },
    fileSizeBytes: {
      type: Number,
      min: 0,
      default: null,
    },
    sha256Checksum: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      match: [
        /^$|^[a-f0-9]{64}$/,
        "SHA-256 checksum must be a 64-character lowercase hexadecimal string.",
      ],
    },
    originalFileName: {
      type: String,
      trim: true,
      default: "",
      maxlength: 255,
    },
    generatedAt: {
      type: Date,
      default: null,
    },
    storageStatus: {
      type: String,
      enum: ISSUANCE_STORAGE_STATUSES,
      default: "NotStored",
    },
  },
  { _id: false }
);

const documentIssuanceSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: [true, "instituteId is required."],
      immutable: true,
      index: true,
    },

    documentType: {
      type: String,
      enum: ISSUANCE_DOCUMENT_TYPES,
      required: [true, "documentType is required."],
      immutable: true,
    },

    sourceModel: {
      type: String,
      enum: ISSUANCE_SOURCE_MODELS,
      required: [true, "sourceModel is required."],
      immutable: true,
      validate: {
        validator(value) {
          const docType =
            typeof this?.get === "function"
              ? this.get("documentType")
              : this?.documentType;
          return ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL[docType] === value;
        },
        message(props) {
          return `Invalid sourceModel "${props?.value}" for the given documentType.`;
        },
      },
    },

    sourceRecordId: {
      type: Schema.Types.ObjectId,
      required: [true, "sourceRecordId is required."],
      immutable: true,
    },

    sourceDocumentNumber: {
      type: String,
      trim: true,
      default: "",
      maxlength: 120,
      immutable: true,
    },

    issuanceNumber: {
      type: String,
      required: [true, "issuanceNumber is required."],
      trim: true,
      uppercase: true,
      maxlength: 80,
      immutable: true,
    },

    issuanceSequence: {
      type: Number,
      required: [true, "issuanceSequence is required."],
      min: [1, "issuanceSequence must be at least 1."],
      immutable: true,
      validate: {
        validator: Number.isInteger,
        message: "issuanceSequence must be an integer.",
      },
    },

    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 160,
      default: undefined,
      immutable: true,
    },

    fingerprintVersion: {
      type: Number,
      min: [1, "fingerprintVersion must be at least 1."],
      default: null,
      immutable: true,
      validate: {
        validator: (value) =>
          value === null || value === undefined || Number.isInteger(value),
        message: "fingerprintVersion must be a positive integer.",
      },
    },

    contentFingerprint: {
      type: String,
      trim: true,
      lowercase: true,
      default: undefined,
      immutable: true,
      match: [
        /^[a-f0-9]{64}$/,
        "contentFingerprint must be a 64-character lowercase hexadecimal SHA-256 string.",
      ],
    },

    sourceDataHash: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      immutable: true,
      match: [
        /^$|^[a-f0-9]{64}$/,
        "sourceDataHash must be a 64-character lowercase hexadecimal SHA-256 string.",
      ],
    },

    designContentHash: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      immutable: true,
      match: [
        /^$|^[a-f0-9]{64}$/,
        "designContentHash must be a 64-character lowercase hexadecimal SHA-256 string.",
      ],
    },

    // Active reservation lock cleared when Failed, Revoked, or Superseded. Never exposed in DTOs.
    contentReservationKey: {
      type: String,
      trim: true,
      maxlength: 220,
      default: undefined,
      select: false,
    },

    status: {
      type: String,
      enum: ISSUANCE_STATUSES,
      default: "Pending",
      required: true,
    },

    issuedAt: {
      type: Date,
      default: null,
    },

    issuedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    failureReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },

    failedAt: {
      type: Date,
      default: null,
    },

    revocationReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    revokedAt: {
      type: Date,
      default: null,
    },

    revokedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    supersededAt: {
      type: Date,
      default: null,
    },

    supersededBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    supersededReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    reissueOf: {
      type: Schema.Types.ObjectId,
      ref: "DocumentIssuance",
      default: null,
      immutable: true,
    },

    supersedesIssuanceId: {
      type: Schema.Types.ObjectId,
      ref: "DocumentIssuance",
      default: null,
      immutable: true,
    },

    supersededByIssuanceId: {
      type: Schema.Types.ObjectId,
      ref: "DocumentIssuance",
      default: null,
    },

    designSnapshot: {
      type: designSnapshotSchema,
      default: () => ({}),
    },

    sourceSnapshot: {
      type: sourceSnapshotSchema,
      default: () => ({}),
    },

    artifact: {
      type: artifactMetadataSchema,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "documentissuances",
  }
);

documentIssuanceSchema.pre("validate", function normalizeOptionalFields(next) {
  if (typeof this.idempotencyKey === "string") {
    const trimmed = this.idempotencyKey.trim();
    this.idempotencyKey = trimmed || undefined;
  }
  if (typeof this.contentFingerprint === "string") {
    const trimmedFp = this.contentFingerprint.trim().toLowerCase();
    this.contentFingerprint = trimmedFp || undefined;
  }
  if (typeof this.contentReservationKey === "string") {
    const trimmedRes = this.contentReservationKey.trim();
    this.contentReservationKey = trimmedRes || undefined;
  }
  next();
});

// 1. Tenant + documentType + sourceRecord + sequence
documentIssuanceSchema.index(
  {
    instituteId: 1,
    documentType: 1,
    sourceRecordId: 1,
    issuanceSequence: 1,
  },
  {
    unique: true,
    name: "uniq_issuance_source_sequence",
  }
);

// 2. Tenant + issuanceNumber
documentIssuanceSchema.index(
  {
    instituteId: 1,
    issuanceNumber: 1,
  },
  {
    unique: true,
    name: "uniq_issuance_number_per_institute",
  }
);

// 3. Tenant + idempotencyKey (unique when provided)
documentIssuanceSchema.index(
  {
    instituteId: 1,
    idempotencyKey: 1,
  },
  {
    unique: true,
    name: "uniq_issuance_idempotency_key",
    partialFilterExpression: {
      idempotencyKey: { $type: "string" },
    },
  }
);

// 4. Tenant + documentType + status + issue date
documentIssuanceSchema.index(
  {
    instituteId: 1,
    documentType: 1,
    status: 1,
    issuedAt: -1,
    createdAt: -1,
  },
  {
    name: "idx_issuance_history_lookup",
  }
);

// 5. Private artifact lookup by issuance ID
documentIssuanceSchema.index(
  {
    _id: 1,
    instituteId: 1,
    "artifact.storageStatus": 1,
  },
  {
    name: "idx_issuance_private_artifact_lookup",
  }
);

// 6. Active content reservation lock (prevents duplicate Pending/Issued for identical fingerprint)
documentIssuanceSchema.index(
  {
    instituteId: 1,
    contentReservationKey: 1,
  },
  {
    unique: true,
    name: "uniq_issuance_active_content_reservation",
    partialFilterExpression: {
      contentReservationKey: { $type: "string" },
    },
  }
);

// 7. Reusable issuance lookup by tenant, source, and verified content fingerprint
documentIssuanceSchema.index(
  {
    instituteId: 1,
    documentType: 1,
    sourceRecordId: 1,
    fingerprintVersion: 1,
    contentFingerprint: 1,
    status: 1,
    "artifact.storageStatus": 1,
    issuedAt: -1,
    issuanceSequence: -1,
  },
  {
    name: "idx_issuance_reusable_fingerprint",
  }
);

const documentIssuanceCounterSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
    },
    scopeKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },
    sequence: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "documentissuancecounters",
  }
);

documentIssuanceCounterSchema.index(
  { instituteId: 1, scopeKey: 1 },
  { unique: true, name: "uniq_document_issuance_counter_scope" }
);

export const getDocumentIssuanceModel = (connection = mongoose.connection) =>
  connection.models.DocumentIssuance ||
  connection.model("DocumentIssuance", documentIssuanceSchema);

export const getDocumentIssuanceCounterModel = (
  connection = mongoose.connection
) =>
  connection.models.DocumentIssuanceCounter ||
  connection.model("DocumentIssuanceCounter", documentIssuanceCounterSchema);

const DocumentIssuance = getDocumentIssuanceModel(mongoose.connection);

export default DocumentIssuance;
