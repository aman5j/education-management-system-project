import mongoose from "mongoose";

const { Schema } = mongoose;

export const TRANSCODE_JOB_STATUSES = Object.freeze([
  "queued",
  "processing",
  "ready",
  "failed",
  "cancelled",
]);

const lectureTranscodeJobSchema = new Schema(
  {
    jobId: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      maxlength: 100,
    },

    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      immutable: true,
    },

    lectureId: {
      type: Schema.Types.ObjectId,
      ref: "Lecture",
      required: true,
      immutable: true,
    },

    sourceDriveFileId: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
      maxlength: 256,
    },

    processingVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },

    status: {
      type: String,
      enum: TRANSCODE_JOB_STATUSES,
      default: "queued",
    },

    progressPercent: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },

    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },

    maxAttempts: {
      type: Number,
      default: 3,
      min: 1,
      max: 10,
    },

    workerId: {
      type: String,
      default: "",
      trim: true,
      maxlength: 120,
    },

    lockExpiresAt: {
      type: Date,
      default: null,
    },

    nextAttemptAt: {
      type: Date,
      default: () => new Date(),
    },

    storagePrefix: {
      type: String,
      default: "",
      trim: true,
      maxlength: 512,
    },

    masterManifestKey: {
      type: String,
      default: "",
      trim: true,
      maxlength: 512,
    },

    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    startedAt: {
      type: Date,
      default: null,
    },

    completedAt: {
      type: Date,
      default: null,
    },

    failedAt: {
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

    cleanupState: {
      type: String,
      enum: ["none", "pending", "cleaned", "failed"],
      default: "none",
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

lectureTranscodeJobSchema.index(
  { jobId: 1 },
  { unique: true, name: "uniq_lecture_transcode_job_id" }
);

// Prevent duplicate simultaneous queued/processing jobs for the same lecture source.
lectureTranscodeJobSchema.index(
  { instituteId: 1, lectureId: 1, sourceDriveFileId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["queued", "processing"] },
    },
    name: "uniq_active_transcode_job_per_lecture_source",
  }
);

// Durable worker polling index (supports lease-expiry recovery).
lectureTranscodeJobSchema.index(
  { status: 1, nextAttemptAt: 1, lockExpiresAt: 1 },
  { name: "idx_transcode_worker_claim" }
);

lectureTranscodeJobSchema.index(
  { instituteId: 1, lectureId: 1, createdAt: -1 },
  { name: "idx_transcode_inst_lecture_created" }
);

const LectureTranscodeJob =
  mongoose.models.LectureTranscodeJob ||
  mongoose.model("LectureTranscodeJob", lectureTranscodeJobSchema);

export default LectureTranscodeJob;
