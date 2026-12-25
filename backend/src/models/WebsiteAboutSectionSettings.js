
import mongoose from "mongoose";

const aboutTabSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      enum: ["mission", "vision", "core-values"],
    },
    label: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    contentHtml: {
      type: String,
      default: "",
      maxlength: 200000,
    },
  },
  { _id: false }
);

const websiteAboutSectionSettingsSchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      immutable: true,
    },

    isVisible: {
      type: Boolean,
      default: true,
    },

    eyebrow: {
      type: String,
      trim: true,
      default: "ABOUT US",
      maxlength: 100,
    },

    title: {
      type: String,
      trim: true,
      default: "",
      maxlength: 180,
    },

    description: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },

    tabs: {
      type: [aboutTabSchema],
      default: () => [
        {
          key: "mission",
          label: "Mission",
          contentHtml: "",
        },
        {
          key: "vision",
          label: "Vision",
          contentHtml: "",
        },
        {
          key: "core-values",
          label: "Core Values",
          contentHtml: "",
        },
      ],
      validate: {
        validator: (tabs) =>
          tabs.length === 3 &&
          ["mission", "vision", "core-values"].every(
            (key, index) => tabs[index]?.key === key
          ),
        message:
          "About Section must contain Mission, Vision and Core Values tabs in the correct order.",
      },
    },

    primaryImageUrl: {
      type: String,
      default: "",
      trim: true,
      maxlength: 1000,
    },

    primaryImageVersion: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    secondaryImageUrl: {
      type: String,
      default: "",
      trim: true,
      maxlength: 1000,
    },

    secondaryImageVersion: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    secondaryImageDescription: {
      type: String,
      default: "",
      trim: true,
      maxlength: 1000,
    },

    experienceValue: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },

    experienceSuffix: {
      type: String,
      default: "+",
      trim: true,
      maxlength: 20,
    },

    experienceLabel: {
      type: String,
      default: "Years of Experience",
      trim: true,
      maxlength: 100,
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

websiteAboutSectionSettingsSchema.index(
  { instituteId: 1 },
  {
    unique: true,
    name: "website_about_section_institute_unique",
  }
);

export default mongoose.model(
  "WebsiteAboutSectionSettings",
  websiteAboutSectionSettingsSchema
);
