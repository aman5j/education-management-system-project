import crypto from "node:crypto";
import mongoose from "mongoose";

const { Schema } = mongoose;

export const LIVE_CLASS_STATUSES = Object.freeze([
  "Draft",
  "Scheduled",
  "Live",
  "Completed",
  "Cancelled",
]);

export const LIVE_CLASS_PROVIDERS = Object.freeze(["google_meet", "jitsi"]);

export const LIVE_CLASS_PROVISIONING_STATUSES = Object.freeze([
  "not_started",
  "pending",
  "ready",
  "failed",
  "unknown",
]);

export const GOOGLE_MEET_COHOST_ASSIGNMENT_STATUSES = Object.freeze([
  "pending",
  "assigned",
  "failed",
  "unknown",
]);

export const GOOGLE_MEET_COHOST_REMOVAL_STATUSES = Object.freeze([
  "pending",
  "failed",
  "unknown",
]);

export const GOOGLE_MEET_COHOST_SYNC_STATUSES = Object.freeze([
  "not_started",
  "pending",
  "synced",
  "partial",
  "failed",
  "unknown",
]);

export const GOOGLE_MEET_ACCESS_TYPES = Object.freeze([
  "",
  "OPEN",
  "TRUSTED",
  "RESTRICTED",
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

const generateDefaultProviderRoomId = () =>
  `ems_lc_${crypto.randomBytes(16).toString("hex")}`;

const googleMeetCohostAssignmentSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      required: true,
    },
    memberName: {
      type: String,
      trim: true,
      maxlength: 256,
      default: "",
    },
    role: {
      type: String,
      enum: ["COHOST"],
      default: "COHOST",
    },
    status: {
      type: String,
      enum: {
        values: GOOGLE_MEET_COHOST_ASSIGNMENT_STATUSES,
        message: "Invalid googleMeet cohost status: {VALUE}.",
      },
      default: "pending",
    },
    lastErrorCode: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    lastErrorMessage: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    lastAttemptAt: {
      type: Date,
      default: null,
    },
    assignedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const googleMeetCohostRemovalSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      required: true,
    },
    memberName: {
      type: String,
      trim: true,
      maxlength: 256,
      required: true,
    },
    status: {
      type: String,
      enum: {
        values: GOOGLE_MEET_COHOST_REMOVAL_STATUSES,
        message: "Invalid googleMeet cohost removal status: {VALUE}.",
      },
      default: "pending",
    },
    lastErrorCode: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    lastErrorMessage: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    lastAttemptAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const googleMeetMetadataSchema = new Schema(
  {
    spaceName: {
      type: String,
      trim: true,
      default: undefined,
      match: [
        /^spaces\/[a-zA-Z0-9_-]+$/,
        "googleMeet.spaceName must match spaces/{space}.",
      ],
    },
    meetingUri: {
      type: String,
      trim: true,
      default: "",
      select: false,
    },
    meetingCode: {
      type: String,
      trim: true,
      maxlength: 128,
      default: "",
    },
    accessType: {
      type: String,
      enum: GOOGLE_MEET_ACCESS_TYPES,
      default: "",
    },
    provisioningStatus: {
      type: String,
      enum: {
        values: LIVE_CLASS_PROVISIONING_STATUSES,
        message: "Invalid googleMeet provisioningStatus: {VALUE}.",
      },
      default: "not_started",
    },
    provisionRequestId: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "",
    },
    provisionedAt: {
      type: Date,
      default: null,
    },
    provisionedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    lastErrorCode: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    lastErrorMessage: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    lockExpiresAt: {
      type: Date,
      default: null,
    },
    cohostSyncStatus: {
      type: String,
      enum: {
        values: GOOGLE_MEET_COHOST_SYNC_STATUSES,
        message: "Invalid googleMeet cohostSyncStatus: {VALUE}.",
      },
      default: "not_started",
    },
    cohostSyncUpdatedAt: {
      type: Date,
      default: null,
    },
    cohostSyncErrorCode: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    cohostSyncErrorMessage: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    cohosts: {
      type: [googleMeetCohostAssignmentSchema],
      default: [],
    },
    cohostRemovals: {
      type: [googleMeetCohostRemovalSchema],
      default: [],
    },
  },
  { _id: false }
);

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

    // Assigned faculty/staff (or admin) User conducting the class.
    // Preserved as the primary conductor compatibility field.
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "facultyId is required."],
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

    provider: {
      type: String,
      enum: {
        values: LIVE_CLASS_PROVIDERS,
        message: "Unsupported live class provider: {VALUE}.",
      },
      default: "google_meet",
      required: true,
      immutable: true,
    },

    // Opaque, cryptographically random provider room identifier (used by Jitsi).
    // Google Meet records store space identity in googleMeet and leave this null.
    providerRoomId: {
      type: String,
      trim: true,
      immutable: true,
      default: null,
      maxlength: [160, "providerRoomId cannot exceed 160 characters."],
    },

    // Google Meet space identity & async provisioning state.
    googleMeet: {
      type: googleMeetMetadataSchema,
      default: undefined,
    },

    // Non-secret provider descriptor metadata (e.g. room mode, capabilities).
    providerMetadata: {
      type: Schema.Types.Mixed,
      default: {},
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
  if (this.provider === "jitsi") {
    if (this.isNew && !this.providerRoomId) {
      this.providerRoomId = generateDefaultProviderRoomId();
    }

    if (
      typeof this.providerRoomId !== "string" ||
      !/^[a-zA-Z0-9_-]{16,160}$/.test(this.providerRoomId)
    ) {
      this.invalidate(
        "providerRoomId",
        "providerRoomId is required for Jitsi classes and must be 16-160 alphanumeric, underscore, or hyphen characters."
      );
    }
  } else if (this.provider === "google_meet" && !this.googleMeet) {
    this.googleMeet = { provisioningStatus: "not_started" };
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
  { provider: 1, providerRoomId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      providerRoomId: { $type: "string" },
    },
    name: "uniq_live_class_provider_room",
  }
);

liveClassSchema.index(
  { instituteId: 1, "googleMeet.spaceName": 1 },
  {
    unique: true,
    partialFilterExpression: {
      "googleMeet.spaceName": { $type: "string" },
    },
    name: "uniq_live_class_institute_google_meet_space",
  }
);

liveClassSchema.index(
  { instituteId: 1, provider: 1, "googleMeet.provisioningStatus": 1 },
  { name: "idx_live_class_institute_provider_provisioning" }
);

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
