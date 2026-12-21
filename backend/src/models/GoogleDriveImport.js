import mongoose from "mongoose";

import { SUPPORTED_LECTURE_VIDEO_MIME_TYPES } from "../services/googleDrive/googleDriveFileValidation.service.js";

const googleDriveImportSchema = new mongoose.Schema(
  {
    importId: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      maxlength: 100,
    },

    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    sourceFileId: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      maxlength: 256,
    },

    importedFileId: {
      type: String,
      default: "",
      trim: true,
      maxlength: 256,
    },

    destinationFolderId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 256,
    },

    importMode: {
      type: String,
      enum: ["reused_existing", "copied"],
      required: true,
    },

    status: {
      type: String,
      enum: ["pending", "completed", "failed"],
      default: "pending",
    },

    originalFileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    normalizedMimeType: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      enum: SUPPORTED_LECTURE_VIDEO_MIME_TYPES,
    },

    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },

    errorCode: {
      type: String,
      default: "",
      maxlength: 100,
    },

    errorMessage: {
      type: String,
      default: "",
      maxlength: 500,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

googleDriveImportSchema.index(
  { importId: 1 },
  {
    unique: true,
    name: "uniq_google_drive_import_id",
  }
);

googleDriveImportSchema.index(
  { instituteId: 1, sourceFileId: 1 },
  {
    unique: true,
    name: "uniq_google_drive_import_source_per_institute",
  }
);

googleDriveImportSchema.index(
  { instituteId: 1, createdAt: -1 },
  {
    name: "google_drive_import_institute_created_idx",
  }
);

const GoogleDriveImport =
  mongoose.models.GoogleDriveImport ||
  mongoose.model("GoogleDriveImport", googleDriveImportSchema);

export default GoogleDriveImport;
