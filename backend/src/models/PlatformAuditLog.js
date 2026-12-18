import mongoose from "mongoose";

const PLATFORM_AUDIT_LOG_COLLECTION = "platformauditlogs";

export const DOMAIN_AUDIT_ACTIONS = Object.freeze([
  "domain_added",
  "domain_edited",
  "domain_removed",
  "verification_requested",
  "verification_succeeded",
  "verification_failed",
  "verification_expired",
  "routing_check_performed",
  "routing_verified",
  "netlify_attach_succeeded",
  "netlify_attach_failed",
  "netlify_detach_succeeded",
  "netlify_detach_failed",
  "ssl_provision_requested",
  "ssl_sync_checked",
  "ssl_activated",
  "ssl_failed",
]);

const platformAuditLogSchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      index: true,
    },

    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlatformUser",
      required: true,
      index: true,
    },

    actorEmail: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
      maxlength: 254,
    },

    domain: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
      maxlength: 253,
    },

    previousDomain: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
      maxlength: 253,
    },

    action: {
      type: String,
      enum: DOMAIN_AUDIT_ACTIONS,
      required: true,
      index: true,
    },

    previousStatus: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    newStatus: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    errorCode: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    details: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  }
);

platformAuditLogSchema.index(
  { instituteId: 1, createdAt: -1 },
  { name: "idx_platform_audit_institute_created" }
);

const getPlatformAuditLogModel = (connection) => {
  return (
    connection.models.PlatformAuditLog ||
    connection.model(
      "PlatformAuditLog",
      platformAuditLogSchema,
      PLATFORM_AUDIT_LOG_COLLECTION
    )
  );
};

export default getPlatformAuditLogModel;
