import mongoose from "mongoose";

const { Schema } = mongoose;

const studentLectureProgressSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: [true, "instituteId is required."],
      immutable: true,
    },

    studentId: {
      type: Schema.Types.ObjectId,
      ref: "Student",
      required: [true, "studentId is required."],
      immutable: true,
    },

    lectureId: {
      type: Schema.Types.ObjectId,
      ref: "Lecture",
      required: [true, "lectureId is required."],
      immutable: true,
    },

    lastPositionSeconds: {
      type: Number,
      default: 0,
      min: [0, "lastPositionSeconds cannot be negative."],
    },

    maxPositionSeconds: {
      type: Number,
      default: 0,
      min: [0, "maxPositionSeconds cannot be negative."],
    },

    watchedSeconds: {
      type: Number,
      default: 0,
      min: [0, "watchedSeconds cannot be negative."],
    },

    completionPercent: {
      type: Number,
      default: 0,
      min: [0, "completionPercent cannot be negative."],
      max: [100, "completionPercent cannot exceed 100."],
    },

    isCompleted: {
      type: Boolean,
      default: false,
    },

    completedAt: {
      type: Date,
      default: null,
    },

    firstWatchedAt: {
      type: Date,
      default: null,
    },

    lastWatchedAt: {
      type: Date,
      default: null,
    },

    lastEventAt: {
      type: Date,
      default: null,
    },

    lastHeartbeatId: {
      type: String,
      default: "",
      trim: true,
      maxlength: 64,
    },

    durationSnapshotSeconds: {
      type: Number,
      default: null,
      min: [0, "durationSnapshotSeconds cannot be negative."],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Prevent duplicate progress records per institute/student/lecture.
studentLectureProgressSchema.index(
  { instituteId: 1, studentId: 1, lectureId: 1 },
  {
    unique: true,
    name: "unique_institute_student_lecture_progress",
  }
);

// Lecture-wise reporting index.
studentLectureProgressSchema.index(
  { instituteId: 1, lectureId: 1, isCompleted: 1, lastWatchedAt: -1 },
  { name: "institute_lecture_progress_report" }
);

// Student-wise history index.
studentLectureProgressSchema.index(
  { instituteId: 1, studentId: 1, lastWatchedAt: -1 },
  { name: "institute_student_progress_history" }
);

// Institute-wide completion and date-range reporting index.
studentLectureProgressSchema.index(
  { instituteId: 1, isCompleted: 1, lastWatchedAt: -1 },
  { name: "institute_completion_date_report" }
);

const StudentLectureProgress = mongoose.model(
  "StudentLectureProgress",
  studentLectureProgressSchema
);

export default StudentLectureProgress;
