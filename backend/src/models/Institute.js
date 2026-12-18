
import mongoose from "mongoose";

import {
  isReservedSlug,
  validateCustomDomainPolicy,
} from "../utils/instituteDomain.js";

const instituteSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    },

    contactEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      default: "",
      trim: true,
    },

    // Retained for existing architecture compatibility.
    // This is not a separate MongoDB database selector.
    databaseName: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    domain: {
      type: String,
      default: "",
      lowercase: true,
      trim: true,
      validate: {
        validator(value) {
          if (!value) return true;

          return (
            typeof value === "string" &&
            value.length <= 253 &&
            /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
              value
            )
          );
        },
        message:
          "Enter a valid hostname without protocol, port, or path.",
      },
    },

    domainVerificationStatus: {
      type: String,
      enum: ["not_started", "pending", "verified"],
      default: "not_started",
      index: true,
    },

    domainVerificationTokenHash: {
      type: String,
      default: null,
      select: false,
    },

    domainVerificationRequestedAt: {
      type: Date,
      default: null,
    },

    domainVerificationExpiresAt: {
      type: Date,
      default: null,
    },

    domainVerifiedAt: {
      type: Date,
      default: null,
    },

    domainRoutingStatus: {
      type: String,
      enum: ["not_configured", "pending", "verified", "failed"],
      default: "not_configured",
      index: true,
    },

    domainRoutingCheckedAt: {
      type: Date,
      default: null,
    },

    domainRoutingTarget: {
      type: String,
      default: "",
      trim: true,
      maxlength: 255,
    },

    domainRoutingDetails: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },

    domainRoutingErrorCode: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    domainSslStatus: {
      type: String,
      enum: ["not_configured", "pending", "active", "failed"],
      default: "not_configured",
      index: true,
    },

    domainSslUpdatedAt: {
      type: Date,
      default: null,
    },

    netlifySiteId: {
      type: String,
      default: "",
      trim: true,
      maxlength: 120,
      index: true,
    },

    netlifySiteDefaultDomain: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
      maxlength: 253,
    },

    netlifyDomainAttachStatus: {
      type: String,
      enum: [
        "not_attached",
        "attaching",
        "attached",
        "detach_pending",
        "failed",
      ],
      default: "not_attached",
      index: true,
    },

    netlifyDomainAttachedAt: {
      type: Date,
      default: null,
    },

    netlifySslStatus: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    netlifySslExpiresAt: {
      type: Date,
      default: null,
    },

    netlifyLastSyncedAt: {
      type: Date,
      default: null,
    },

    netlifyLastErrorCode: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    netlifyLastErrorDetails: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },

    status: {
      type: String,
      enum: ["active", "suspended", "deactivated"],
      default: "active",
      index: true,
    },

    provisioningStatus: {
      type: String,
      enum: ["pending", "provisioning", "ready", "failed"],
      default: "pending",
      index: true,
    },

    provisionedAt: {
      type: Date,
      default: null,
    },

    provisioningFailureSummary: {
      type: String,
      default: "",
      maxlength: 1000,
    },

    provisioningLastCheckedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate non-empty domains at the database level.
// Existing domain audit reported no duplicates.
instituteSchema.index(
  { domain: 1 },
  {
    unique: true,
    name: "uniq_institute_domain_nonempty",
    partialFilterExpression: {
      domain: {
        $type: "string",
        $gt: "",
      },
    },
  }
);

// Validate reserved slugs before saving (only when created or slug changed,
// preserving existing legacy records).
instituteSchema.pre("validate", function () {
  if (!this.isNew && !this.isModified("slug")) return;
  if (!this.slug) return;

  this.slug = String(this.slug).trim().toLowerCase();

  if (isReservedSlug(this.slug)) {
    this.invalidate(
      "slug",
      "This institute slug is reserved by the platform."
    );
  }
});

// Validate custom domain policy and domain uniqueness before saving.
// The unique index also protects against concurrent duplicate writes.
instituteSchema.pre("validate", async function () {
  if (!this.domain) return;

  this.domain = String(this.domain).trim().toLowerCase();

  if (this.isNew || this.isModified("domain")) {
    const policy = validateCustomDomainPolicy(this.domain);
    if (!policy.valid) {
      this.invalidate("domain", policy.message);
      return;
    }
  }

  const duplicate = await this.constructor.findOne({
    domain: this.domain,
    _id: { $ne: this._id },
  }).select("_id").lean();

  if (duplicate) {
    this.invalidate(
      "domain",
      "This domain is already registered to another institute."
    );
  }
});

// Changing or removing a domain invalidates its previous ownership, routing, and SSL state.
instituteSchema.pre("validate", function () {
  if (!this.isModified("domain") || this.isNew) return;

  this.domainVerificationStatus = "not_started";
  this.domainVerificationTokenHash = null;
  this.domainVerificationRequestedAt = null;
  this.domainVerificationExpiresAt = null;
  this.domainVerifiedAt = null;

  this.domainRoutingStatus = "not_configured";
  this.domainRoutingCheckedAt = null;
  this.domainRoutingTarget = "";
  this.domainRoutingDetails = "";
  this.domainRoutingErrorCode = "";

  this.domainSslStatus = "not_configured";
  this.domainSslUpdatedAt = null;

  this.netlifySiteId = "";
  this.netlifySiteDefaultDomain = "";
  this.netlifyDomainAttachStatus = "not_attached";
  this.netlifyDomainAttachedAt = null;
  this.netlifySslStatus = "";
  this.netlifySslExpiresAt = null;
  this.netlifyLastSyncedAt = null;
  this.netlifyLastErrorCode = "";
  this.netlifyLastErrorDetails = "";
});

const getInstituteModel = (connection) => {
  return (
    connection.models.Institute ||
    connection.model("Institute", instituteSchema)
  );
};

export default getInstituteModel;
