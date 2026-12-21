import mongoose from "mongoose";

import { SUPPORTED_LECTURE_VIDEO_MIME_TYPES } from "../services/googleDrive/googleDriveFileValidation.service.js";

const googleDriveUploadSchema = new mongoose.Schema(
  {
    uploadId: {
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

    expectedSizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },

    status: {
      type: String,
      enum: ["initiated", "completed", "failed", "expired"],
      default: "initiated",
    },

    driveFileId: {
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

    uploadExpiresAt: {
      type: Date,
      required: true,
    },

    completedAt: {
      type: Date,
      default: null,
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

googleDriveUploadSchema.index(
  { uploadId: 1 },
  {
    unique: true,
    name: "uniq_google_drive_upload_id",
  }
);

googleDriveUploadSchema.index(
  { instituteId: 1, createdAt: -1 },
  {
    name: "google_drive_upload_institute_created_idx",
  }
);

googleDriveUploadSchema.index(
  { instituteId: 1, status: 1 },
  {
    name: "google_drive_upload_institute_status_idx",
  }
);

const GoogleDriveUpload =
  mongoose.models.GoogleDriveUpload ||
  mongoose.model("GoogleDriveUpload", googleDriveUploadSchema);

export default GoogleDriveUpload;
