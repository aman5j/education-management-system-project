import mongoose from "mongoose";

const websiteContactSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: "default",
      immutable: true,
    },

    enabled: {
      type: Boolean,
      default: true,
    },

    heading: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "Get in Touch",
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default:
        "Have a question? Send us a message and our team will help you.",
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

// ==========================================
// Institute ownership metadata
// Added by EMS Institute Ownership Phase
// ==========================================
websiteContactSettingsSchema.add({
  instituteId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
});

websiteContactSettingsSchema.index({ instituteId: 1, key: 1 }, { unique: true, name: "institute_settings_key_unique" });

export default mongoose.model(
  "WebsiteContactSettings",
  websiteContactSettingsSchema
);