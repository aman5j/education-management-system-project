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

export const LIVE_CLASS_PROVIDERS = Object.freeze(["jitsi"]);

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

    course_id: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: [true, "course_id is required."],
      index: true,
    },

    // Optional subject within the selected course.
    subject_id: {
      type: Schema.Types.ObjectId,
      ref: "Subject",
      default: null,
      index: true,
    },

    batch_id: {
      type: Schema.Types.ObjectId,
      ref: "Batch",
      required: [true, "batch_id is required."],
      index: true,
    },

    // Assigned faculty/staff (or admin) User conducting the class.
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "facultyId is required."],
      index: true,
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
      default: "jitsi",
      required: true,
      immutable: true,
    },

    // Opaque, cryptographically random provider room identifier.
    // Never store signing secrets or public unauthenticated URLs here.
    providerRoomId: {
      type: String,
      required: [true, "providerRoomId is required."],
      trim: true,
      immutable: true,
      default: generateDefaultProviderRoomId,
      minlength: [16, "providerRoomId must be at least 16 characters."],
      maxlength: [160, "providerRoomId cannot exceed 160 characters."],
      match: [
        /^[a-zA-Z0-9_-]{16,160}$/,
        "providerRoomId must contain only alphanumeric, underscore, or hyphen characters.",
      ],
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
    name: "uniq_live_class_provider_room",
  }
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
