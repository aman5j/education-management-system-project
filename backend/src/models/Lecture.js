import mongoose from "mongoose";

import { SUPPORTED_LECTURE_VIDEO_MIME_TYPES } from "../services/googleDrive/googleDriveFileValidation.service.js";

const { Schema } = mongoose;

export const LECTURE_STATUSES = Object.freeze([
  "Draft",
  "Published",
  "Archived",
]);

export const LECTURE_DRIVE_SOURCE_TYPES = Object.freeze([
  "upload",
  "import",
  "library",
]);

export const LECTURE_MEDIA_STATUSES = Object.freeze([
  "active",
  "missing",
  "trashed",
  "unverified",
]);

const videoMetaSchema = new Schema(
  {
    originalFileName: {
      type: String,
      default: "",
      trim: true,
      maxlength: 255,
    },

    mimeType: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      enum: SUPPORTED_LECTURE_VIDEO_MIME_TYPES,
    },

    sizeBytes: {
      type: Number,
      default: null,
      min: 0,
    },

    lastVerifiedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const lectureSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: [true, "instituteId is required."],
      immutable: true,
      index: true,
    },

    title: {
      type: String,
      required: [true, "Lecture title is required."],
      trim: true,
      minlength: [2, "Lecture title must be at least 2 characters."],
      maxlength: [200, "Lecture title cannot exceed 200 characters."],
    },

    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: [5000, "Description cannot exceed 5000 characters."],
    },

    course_id: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: [true, "course_id is required."],
    },

    // Optional subject; when set, must be Active and belong to course.subjects.
    subject_id: {
      type: Schema.Types.ObjectId,
      ref: "Subject",
      default: null,
    },

    // Empty array means all eligible batches in the selected course.
    batch_ids: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "Batch",
        },
      ],
      default: [],
    },

    chapterTitle: {
      type: String,
      default: "",
      trim: true,
      maxlength: [150, "Chapter title cannot exceed 150 characters."],
    },

    displayOrder: {
      type: Number,
      default: 0,
      min: [0, "displayOrder cannot be negative."],
    },

    durationSeconds: {
      type: Number,
      default: null,
      min: [0, "durationSeconds cannot be negative."],
    },

    driveFileId: {
      type: String,
      required: [true, "driveFileId is required."],
      trim: true,
      maxlength: 256,
    },

    driveFolderId: {
      type: String,
      required: [true, "driveFolderId is required."],
      trim: true,
      maxlength: 256,
    },

    driveSourceType: {
      type: String,
      enum: {
        values: LECTURE_DRIVE_SOURCE_TYPES,
        message: "Invalid driveSourceType: {VALUE}.",
      },
      required: true,
    },

    uploadRecordId: {
      type: Schema.Types.ObjectId,
      ref: "GoogleDriveUpload",
      default: null,
    },

    importRecordId: {
      type: Schema.Types.ObjectId,
      ref: "GoogleDriveImport",
      default: null,
    },

    videoMeta: {
      type: videoMetaSchema,
      required: true,
    },

    mediaStatus: {
      type: String,
      enum: {
        values: LECTURE_MEDIA_STATUSES,
        message: "Invalid mediaStatus: {VALUE}.",
      },
      default: "active",
    },

    status: {
      type: String,
      enum: {
        values: LECTURE_STATUSES,
        message: "Invalid lecture status: {VALUE}.",
      },
      default: "Draft",
    },

    publishedAt: {
      type: Date,
      default: null,
    },

    archivedAt: {
      type: Date,
      default: null,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "createdBy is required."],
      immutable: true,
    },

    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Non-unique driveFileId index: one Drive video may intentionally be reused
// across multiple lectures/courses/batches within the same institute.
lectureSchema.index(
  { instituteId: 1, course_id: 1, subject_id: 1, status: 1, displayOrder: 1 },
  { name: "idx_lecture_inst_course_subj_status_order" }
);

lectureSchema.index(
  { instituteId: 1, batch_ids: 1, status: 1 },
  { name: "idx_lecture_inst_batches_status" }
);

lectureSchema.index(
  { instituteId: 1, createdBy: 1, createdAt: -1 },
  { name: "idx_lecture_inst_creator_created" }
);

lectureSchema.index(
  { instituteId: 1, status: 1, createdAt: -1 },
  { name: "idx_lecture_inst_status_created" }
);

lectureSchema.index(
  { instituteId: 1, driveFileId: 1 },
  { name: "idx_lecture_inst_drive_file" }
);

const Lecture =
  mongoose.models.Lecture || mongoose.model("Lecture", lectureSchema);

export default Lecture;
