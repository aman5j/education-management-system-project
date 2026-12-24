
import mongoose from "mongoose";

const siteSettingsSchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      immutable: true,
    },

    siteTitle: {
      type: String,
      trim: true,
      default: "",
      maxlength: 150,
    },

    siteDescription: {
      type: String,
      trim: true,
      default: "",
      maxlength: 320,
    },

    // Reserved for Phase 23C favicon upload.
    faviconUrl: {
      type: String,
      trim: true,
      default: "",
      maxlength: 1000,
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

siteSettingsSchema.index(
  { instituteId: 1 },
  {
    unique: true,
    name: "site_settings_institute_unique",
  }
);

const SiteSettings = mongoose.model(
  "SiteSettings",
  siteSettingsSchema
);

export default SiteSettings;
