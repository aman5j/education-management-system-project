import mongoose from "mongoose";

import {
  LIVE_CLASS_MEETING_MODES,
  LIVE_CLASS_MEETING_PLATFORM_LABELS,
  LIVE_CLASS_MEETING_PLATFORM_OPTIONS,
  LIVE_CLASS_MEETING_PLATFORMS,
  validateManualMeetingInput,
} from "../services/liveClass/meetingUrlValidator.js";

const { Schema } = mongoose;

export {
  LIVE_CLASS_MEETING_MODES,
  LIVE_CLASS_MEETING_PLATFORMS,
  LIVE_CLASS_MEETING_PLATFORM_LABELS,
  LIVE_CLASS_MEETING_PLATFORM_OPTIONS,
};

export const LIVE_CLASS_STATUSES = Object.freeze([
  "Draft",
  "Scheduled",
  "Live",
  "Completed",
  "Cancelled",
]);

export const LIVE_CLASS_AUDIENCE_STUDENT_MODES = Object.freeze([
  "all",
  "selected",
  "academic",
]);

export const LIVE_CLASS_AUDIENCE_FACULTY_MODES = Object.freeze([
  "none",
  "all",
  "selected",
]);

export const ALLOWED_LIVE_CLASS_TRANSITIONS = Object.freeze({
  Draft: ["Scheduled", "Cancelled"],
  Scheduled: ["Draft", "Live", "Cancelled"],
  Live: ["Completed", "Cancelled"],
  Completed: [],
  Cancelled: [],
});

export const canTransitionLiveClassStatus = (fromStatus, toStatus) => {
  if (fromStatus === toStatus) {
    return LIVE_CLASS_STATUSES.includes(toStatus);
  }

  const allowedTargets = ALLOWED_LIVE_CLASS_TRANSITIONS[fromStatus];
  return Array.isArray(allowedTargets) && allowedTargets.includes(toStatus);
};

const liveClassAudienceSchema = new Schema(
  {
    studentMode: {
      type: String,
      enum: {
        values: LIVE_CLASS_AUDIENCE_STUDENT_MODES,
        message: "Invalid audience.studentMode: {VALUE}.",
      },
      default: undefined,
      validate: {
        validator: (value) => value !== null,
        message: "Invalid audience.studentMode: null.",
      },
    },
    studentIds: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "Student",
        },
      ],
      default: [],
    },
    facultyMode: {
      type: String,
      enum: {
        values: LIVE_CLASS_AUDIENCE_FACULTY_MODES,
        message: "Invalid audience.facultyMode: {VALUE}.",
      },
      default: undefined,
      validate: {
        validator: (value) => value !== null,
        message: "Invalid audience.facultyMode: null.",
      },
    },
    facultyIds: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "User",
        },
      ],
      default: [],
    },
  },
  { _id: false }
);

const liveClassSchema = new Schema(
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
      required: [true, "Class title is required."],
      trim: true,
      minlength: [2, "Class title must be at least 2 characters."],
      maxlength: [200, "Class title cannot exceed 200 characters."],
    },

    description: {
      type: String,
      trim: true,
      maxlength: [5000, "Description cannot exceed 5000 characters."],
      default: "",
    },

    // Legacy single-course field preserved for backward compatibility; optional for new records.
    course_id: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      default: null,
      index: true,
    },

    // Multi-course targeting support; empty when no course is selected.
    courseIds: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "Course",
        },
      ],
      default: [],
    },

    // Optional subject within the selected course.
    subject_id: {
      type: Schema.Types.ObjectId,
      ref: "Subject",
      default: null,
      index: true,
    },

    // Optional single-batch targeting field.
    batch_id: {
      type: Schema.Types.ObjectId,
      ref: "Batch",
      default: null,
      index: true,
    },

    // Optional assigned faculty/staff (or admin) User metadata;
    // createdBy is the authoritative host for manual meeting-link classes.
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    // Additional/multi-conductor User IDs for classes with multiple conductors.
    conductorIds: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "User",
        },
      ],
      default: [],
    },

    // Explicit audience targeting configuration; left undefined for legacy records.
    audience: {
      type: liveClassAudienceSchema,
      default: undefined,
    },

    // Stored in UTC as Date objects.
    scheduledStartAt: {
      type: Date,
      required: [true, "scheduledStartAt is required."],
      index: true,
    },

    scheduledEndAt: {
      type: Date,
      required: [true, "scheduledEndAt is required."],
    },

    actualStartedAt: {
      type: Date,
      default: null,
    },

    actualEndedAt: {
      type: Date,
      default: null,
    },

    cancelledAt: {
      type: Date,
      default: null,
    },

    cancellationReason: {
      type: String,
      trim: true,
      maxlength: [500, "Cancellation reason cannot exceed 500 characters."],
      default: "",
    },

    status: {
      type: String,
      enum: {
        values: LIVE_CLASS_STATUSES,
        message: "Invalid live class status: {VALUE}.",
      },
      default: "Draft",
      required: true,
      index: true,
    },

    // Manual meeting-link fields.
    meetingMode: {
      type: String,
      enum: {
        values: LIVE_CLASS_MEETING_MODES,
        message: "Invalid live class meetingMode: {VALUE}.",
      },
      default: "manual",
      immutable: true,
      index: true,
    },

    meetingPlatform: {
      type: String,
      enum: {
        values: LIVE_CLASS_MEETING_PLATFORMS,
        message: "Unsupported meeting platform: {VALUE}.",
      },
      default: undefined,
    },

    meetingUrl: {
      type: String,
      trim: true,
      default: undefined,
      maxlength: [2048, "meetingUrl cannot exceed 2048 characters."],
      select: false,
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

liveClassSchema.post("init", function recordPersistedStatus() {
  this.$locals.persistedStatus = this.status;
});

liveClassSchema.post("save", function updatePersistedStatus(doc) {
  if (doc?.$locals) {
    doc.$locals.persistedStatus = doc.status;
  }
});

liveClassSchema.pre("validate", function validateScheduleAndLifecycle(next) {
  if (
    this.isNew ||
    this.isModified("meetingPlatform") ||
    this.isModified("meetingUrl") ||
    this.isSelected("meetingUrl")
  ) {
    if (!LIVE_CLASS_MEETING_PLATFORMS.includes(this.meetingPlatform)) {
      this.invalidate(
        "meetingPlatform",
        "meetingPlatform is required for manual live classes and must be google_meet, zoom, microsoft_teams, or other."
      );
    } else {
      try {
        const validated = validateManualMeetingInput({
          meetingPlatform: this.meetingPlatform,
          meetingUrl: this.meetingUrl,
        });
        this.meetingPlatform = validated.meetingPlatform;
        this.meetingUrl = validated.meetingUrl;
      } catch (error) {
        const targetField =
          error?.code === "MEETING_PLATFORM_REQUIRED" ||
          error?.code === "INVALID_MEETING_PLATFORM"
            ? "meetingPlatform"
            : "meetingUrl";
        this.invalidate(targetField, error.message);
      }
    }
  }

  if (this.scheduledStartAt && this.scheduledEndAt) {
    const startMs = new Date(this.scheduledStartAt).getTime();
    const endMs = new Date(this.scheduledEndAt).getTime();

    if (Number.isNaN(startMs)) {
      this.invalidate("scheduledStartAt", "scheduledStartAt must be a valid UTC date.");
    }

    if (Number.isNaN(endMs)) {
      this.invalidate("scheduledEndAt", "scheduledEndAt must be a valid UTC date.");
    }

    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs <= startMs) {
      this.invalidate(
        "scheduledEndAt",
        "scheduledEndAt must be later than scheduledStartAt."
      );
    }
  }

  if (
    !this.isNew &&
    this.isModified("status") &&
    this.$locals.persistedStatus &&
    !canTransitionLiveClassStatus(this.$locals.persistedStatus, this.status)
  ) {
    this.invalidate(
      "status",
      `Invalid live class status transition from "${this.$locals.persistedStatus}" to "${this.status}".`
    );
  }

  next();
});

liveClassSchema.index(
  { instituteId: 1, batch_id: 1, scheduledStartAt: 1, status: 1 },
  { name: "idx_live_class_institute_batch_schedule" }
);

liveClassSchema.index(
  { instituteId: 1, facultyId: 1, scheduledStartAt: 1, status: 1 },
  { name: "idx_live_class_institute_faculty_schedule" }
);

liveClassSchema.index(
  { instituteId: 1, course_id: 1, status: 1, scheduledStartAt: -1 },
  { name: "idx_live_class_institute_course_status" }
);

liveClassSchema.index(
  { instituteId: 1, status: 1, scheduledStartAt: 1 },
  { name: "idx_live_class_institute_status_start" }
);

export const getLiveClassModel = (connection = mongoose.connection) =>
  connection.models.LiveClass || connection.model("LiveClass", liveClassSchema);

const LiveClass = getLiveClassModel(mongoose.connection);

export default LiveClass;
