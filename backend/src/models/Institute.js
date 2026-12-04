
import mongoose from "mongoose";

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

    domainVerifiedAt: {
      type: Date,
      default: null,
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

// Validate domain uniqueness before saving.
// The unique index also protects against concurrent duplicate writes.
instituteSchema.pre("validate", async function () {
  if (!this.domain) return;

  this.domain = String(this.domain).trim().toLowerCase();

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

// Changing a domain invalidates its previous ownership verification.
instituteSchema.pre("validate", function () {
  if (!this.isModified("domain") || this.isNew) return;

  this.domainVerificationStatus = "not_started";
  this.domainVerificationTokenHash = null;
  this.domainVerificationRequestedAt = null;
  this.domainVerifiedAt = null;
});

const getInstituteModel = (connection) => {
  return (
    connection.models.Institute ||
    connection.model("Institute", instituteSchema)
  );
};

export default getInstituteModel;
