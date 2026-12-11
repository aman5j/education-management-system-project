import mongoose from "mongoose";

const { Schema } = mongoose;

export const VERIFICATION_DOCUMENT_TYPES = [
  "certificate",
  "studentIdCard",
  "paymentReceipt",
  "admissionForm",
  "hallTicket",
];

export const VERIFICATION_DOCUMENT_MODELS = [
  "Certificate",
  "Student",
  "Payment",
  "StudentAdmission",
  "HallTicket",
];

export const VERIFICATION_STATUSES = ["Active", "Revoked"];

const documentVerificationSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      index: true,
    },

    documentType: {
      type: String,
      enum: VERIFICATION_DOCUMENT_TYPES,
      required: true,
    },

    documentModel: {
      type: String,
      enum: VERIFICATION_DOCUMENT_MODELS,
      required: true,
    },

    documentId: {
      type: Schema.Types.ObjectId,
      required: true,
    },

    issuanceId: {
      type: Schema.Types.ObjectId,
      ref: "DocumentIssuance",
      default: null,
    },

    documentNumber: {
      type: String,
      trim: true,
      default: "",
      maxlength: 120,
    },

    // Store only a SHA-256 hash of the verification secret; never store plaintext tokens.
    tokenHash: {
      type: String,
      required: true,
      trim: true,
      match: /^[a-f0-9]{64}$/,
      select: false,
    },

    status: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "Active",
      required: true,
    },

    issuedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },

    issuedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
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

    revocationReason: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    metadata: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "documentverifications",
  }
);

documentVerificationSchema.index(
  { tokenHash: 1 },
  {
    unique: true,
    name: "uniq_document_verification_token_hash",
  }
);

documentVerificationSchema.index(
  {
    instituteId: 1,
    documentType: 1,
    documentId: 1,
    issuanceId: 1,
  },
  {
    unique: true,
    name: "uniq_document_verification_per_record_issuance",
  }
);

documentVerificationSchema.index(
  {
    instituteId: 1,
    issuanceId: 1,
  },
  {
    unique: true,
    name: "uniq_document_verification_per_issuance",
    partialFilterExpression: {
      issuanceId: { $type: "objectId" },
    },
  }
);

documentVerificationSchema.index(
  {
    instituteId: 1,
    tokenHash: 1,
  },
  {
    name: "idx_document_verification_tenant_token",
  }
);

export const getDocumentVerificationModel = (
  connection = mongoose.connection
) =>
  connection.models.DocumentVerification ||
  connection.model("DocumentVerification", documentVerificationSchema);

const DocumentVerification = getDocumentVerificationModel(mongoose.connection);

export default DocumentVerification;
