
import mongoose from "mongoose";

const { Schema } = mongoose;

const certificateDesignSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      index: true,
    },

    name: {
      type: String,
      required: [true, "Certificate design name is required"],
      trim: true,
      minlength: 2,
      maxlength: 100,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    orientation: {
      type: String,
      enum: ["landscape", "portrait"],
      default: "landscape",
      required: true,
    },

    canvas: {
      width: {
        type: Number,
        default: 1123,
        min: 100,
        max: 5000,
      },
      height: {
        type: Number,
        default: 794,
        min: 100,
        max: 5000,
      },
    },

    // Stores the editor configuration.
    // Phase 2 will populate this with Fabric.js canvas objects.
    designConfiguration: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },

    status: {
      type: String,
      enum: ["Draft", "Active"],
      default: "Draft",
      required: true,
    },

    isDefault: {
      type: Boolean,
      default: false,
    },

    version: {
      type: Number,
      default: 1,
      min: 1,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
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
    collection: "certificatedesigns",
  }
);

// Prevent duplicate design names within the same institute.
certificateDesignSchema.index(
  { instituteId: 1, name: 1 },
  { unique: true }
);

// Only one default design per institute.
certificateDesignSchema.index(
  { instituteId: 1, isDefault: 1 },
  {
    unique: true,
    partialFilterExpression: { isDefault: true },
  }
);

// Useful for institute dashboard filtering.
certificateDesignSchema.index({
  instituteId: 1,
  status: 1,
  createdAt: -1,
});

const CertificateDesign =
  mongoose.models.CertificateDesign ||
  mongoose.model("CertificateDesign", certificateDesignSchema);

export default CertificateDesign;
