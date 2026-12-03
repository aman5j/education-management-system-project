
import mongoose from "mongoose";

const bannerSlideSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      trim: true,
    },
    imageUrl: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    imageVersion: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { _id: false }
);

const websiteBannerSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: "default",
      immutable: true,
    },
    slides: {
      type: [bannerSlideSchema],
      default: [],
      validate: {
        validator: (slides) => slides.length <= 10,
        message: "Maximum 10 banner slides are allowed.",
      },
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
websiteBannerSettingsSchema.add({
  instituteId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
});

websiteBannerSettingsSchema.index({ instituteId: 1, key: 1 }, { unique: true, name: "institute_settings_key_unique" });

export default mongoose.model(
  "WebsiteBannerSettings",
  websiteBannerSettingsSchema
);
