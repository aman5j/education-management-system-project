import mongoose from "mongoose";

const { Schema } = mongoose;

export const MAX_DOCUMENT_ISSUANCE_PDF_SIZE = 10 * 1024 * 1024;

const documentIssuanceArtifactSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: [true, "instituteId is required."],
      immutable: true,
      index: true,
    },

    issuanceId: {
      type: Schema.Types.ObjectId,
      ref: "DocumentIssuance",
      required: [true, "issuanceId is required."],
      immutable: true,
    },

    storageProvider: {
      type: String,
      enum: ["mongodb_binary"],
      default: "mongodb_binary",
      required: true,
      immutable: true,
    },

    // Protected PDF binary data; never selected by default or returned in JSON DTOs.
    pdfData: {
      type: Buffer,
      required: [true, "PDF binary data is required."],
      select: false,
    },

    mimeType: {
      type: String,
      enum: ["application/pdf"],
      default: "application/pdf",
      required: true,
    },

    fileSizeBytes: {
      type: Number,
      required: [true, "fileSizeBytes is required."],
      min: [100, "PDF file size is too small to be a valid PDF."],
      max: [
        MAX_DOCUMENT_ISSUANCE_PDF_SIZE,
        "Document PDF cannot exceed 10 MB.",
      ],
      validate: {
        validator: Number.isInteger,
        message: "fileSizeBytes must be an integer.",
      },
    },

    sha256Checksum: {
      type: String,
      required: [true, "sha256Checksum is required."],
      trim: true,
      lowercase: true,
      match: [
        /^[a-f0-9]{64}$/,
        "sha256Checksum must be a 64-character lowercase hexadecimal string.",
      ],
    },

    originalFileName: {
      type: String,
      trim: true,
      default: "document.pdf",
      maxlength: 255,
    },

    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "documentissuanceartifacts",
  }
);

documentIssuanceArtifactSchema.index(
  {
    instituteId: 1,
    issuanceId: 1,
  },
  {
    unique: true,
    name: "uniq_artifact_per_institute_issuance",
  }
);

documentIssuanceArtifactSchema.index(
  {
    instituteId: 1,
    sha256Checksum: 1,
  },
  {
    name: "idx_artifact_institute_checksum",
  }
);

documentIssuanceArtifactSchema.index(
  {
    instituteId: 1,
    createdAt: -1,
  },
  {
    name: "idx_artifact_institute_created",
  }
);

export const getDocumentIssuanceArtifactModel = (
  connection = mongoose.connection
) =>
  connection.models.DocumentIssuanceArtifact ||
  connection.model("DocumentIssuanceArtifact", documentIssuanceArtifactSchema);

const DocumentIssuanceArtifact = getDocumentIssuanceArtifactModel(
  mongoose.connection
);

export default DocumentIssuanceArtifact;
