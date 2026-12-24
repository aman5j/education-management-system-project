
import mongoose from "mongoose";

const policyVersionSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      trim: true,
      required: true,
      maxlength: 150,
    },

    contentHtml: {
      type: String,
      default: "",
      maxlength: 200000,
    },

    bannerImageUrl: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
    },
  },
  {
    _id: false,
  }
);

const websitePolicySchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      immutable: true,
    },

    policyType: {
      type: String,
      required: true,
      enum: [
        "privacy-policy",
        "terms-and-conditions",
        "refund-policy",
      ],
    },

    draft: {
      type: policyVersionSchema,
      required: true,
      default: () => ({}),
    },

    published: {
      type: policyVersionSchema,
      default: null,
    },

    isPublished: {
      type: Boolean,
      default: false,
    },

    publishedAt: {
      type: Date,
      default: null,
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

websitePolicySchema.index(
  {
    instituteId: 1,
    policyType: 1,
  },
  {
    unique: true,
    name: "institute_policy_type_unique",
  }
);

export default mongoose.model(
  "WebsitePolicy",
  websitePolicySchema
);
