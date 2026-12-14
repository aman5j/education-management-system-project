import mongoose from "mongoose";

const { Schema } = mongoose;

export const LIVE_CLASS_ATTENDANCE_STATUSES = Object.freeze([
  "Present",
  "Absent",
  "Late",
  "Partial",
  "Excused",
]);

export const LIVE_CLASS_ATTENDANCE_EVENT_TYPES = Object.freeze([
  "join",
  "leave",
]);

export const LIVE_CLASS_ATTENDANCE_EVENT_SOURCES = Object.freeze([
  "provider_webhook",
  "provider_api",
  "server_verified",
  "manual_adjustment",
]);

const liveClassAttendanceEventSchema = new Schema(
  {
    eventType: {
      type: String,
      enum: {
        values: LIVE_CLASS_ATTENDANCE_EVENT_TYPES,
        message: "Invalid attendance eventType: {VALUE}.",
      },
      required: [true, "eventType is required."],
    },

    occurredAt: {
      type: Date,
      required: [true, "occurredAt is required."],
    },

    source: {
      type: String,
      enum: {
        values: LIVE_CLASS_ATTENDANCE_EVENT_SOURCES,
        message: "Invalid attendance event source: {VALUE}.",
      },
      required: [true, "source is required."],
    },

    // Used for future idempotent deduplication of provider-verified events.
    providerEventId: {
      type: String,
      trim: true,
      maxlength: [160, "providerEventId cannot exceed 160 characters."],
      default: "",
    },

    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    metadata: {
      type: Schema.Types.Mixed,
      default: {},
      select: false,
    },
  },
  { _id: true }
);

const liveClassAttendanceSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: [true, "instituteId is required."],
      immutable: true,
      index: true,
    },

    liveClassId: {
      type: Schema.Types.ObjectId,
      ref: "LiveClass",
      required: [true, "liveClassId is required."],
      immutable: true,
      index: true,
    },

    student_id: {
      type: Schema.Types.ObjectId,
      ref: "Student",
      required: [true, "student_id is required."],
      immutable: true,
      index: true,
    },

    // Server-verified join/leave audit trail; never populated from untrusted client claims.
    events: {
      type: [liveClassAttendanceEventSchema],
      default: [],
    },

    totalDurationSeconds: {
      type: Number,
      default: 0,
      min: [0, "totalDurationSeconds cannot be negative."],
      validate: {
        validator: (value) => Number.isFinite(value) && value >= 0,
        message: "totalDurationSeconds must be a non-negative finite number.",
      },
    },

    attendanceStatus: {
      type: String,
      enum: {
        values: LIVE_CLASS_ATTENDANCE_STATUSES,
        message: "Invalid attendanceStatus: {VALUE}.",
      },
      default: "Absent",
      required: true,
      index: true,
    },

    lastJoinedAt: {
      type: Date,
      default: null,
    },

    lastLeftAt: {
      type: Date,
      default: null,
    },

    manualOverride: {
      type: Boolean,
      default: false,
    },

    overrideReason: {
      type: String,
      trim: true,
      maxlength: [500, "overrideReason cannot exceed 500 characters."],
      default: "",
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

liveClassAttendanceSchema.pre("validate", function validateAttendanceRecord(next) {
  if (this.manualOverride) {
    if (!this.overrideReason || this.overrideReason.trim().length < 3) {
      this.invalidate(
        "overrideReason",
        "overrideReason of at least 3 characters is required when manualOverride is enabled."
      );
    }

    if (!this.updatedBy) {
      this.invalidate(
        "updatedBy",
        "updatedBy is required when manualOverride is enabled."
      );
    }
  }

  next();
});

// Prevent duplicate attendance records for the same institute, class, and student.
liveClassAttendanceSchema.index(
  { instituteId: 1, liveClassId: 1, student_id: 1 },
  {
    unique: true,
    name: "uniq_live_class_attendance_per_student",
  }
);

liveClassAttendanceSchema.index(
  { instituteId: 1, liveClassId: 1, attendanceStatus: 1 },
  { name: "idx_live_class_attendance_class_status" }
);

liveClassAttendanceSchema.index(
  { instituteId: 1, student_id: 1, createdAt: -1 },
  { name: "idx_live_class_attendance_student_history" }
);

export const getLiveClassAttendanceModel = (
  connection = mongoose.connection
) =>
  connection.models.LiveClassAttendance ||
  connection.model("LiveClassAttendance", liveClassAttendanceSchema);

const LiveClassAttendance = getLiveClassAttendanceModel(mongoose.connection);

export default LiveClassAttendance;
