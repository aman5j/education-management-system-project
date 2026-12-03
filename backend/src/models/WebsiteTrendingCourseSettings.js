
import mongoose from "mongoose";

const websiteTrendingCourseSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: "default",
      immutable: true,
    },

    selectedCourseIds: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Course",
        },
      ],
      default: [],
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
websiteTrendingCourseSettingsSchema.add({
  instituteId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
});

websiteTrendingCourseSettingsSchema.index({ instituteId: 1, key: 1 }, { unique: true, name: "institute_settings_key_unique" });

export default mongoose.model(
  "WebsiteTrendingCourseSettings",
  websiteTrendingCourseSettingsSchema
);
