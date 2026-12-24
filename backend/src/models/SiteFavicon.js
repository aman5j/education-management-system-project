
import mongoose from "mongoose";

const siteFaviconSchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      immutable: true,
      index: true,
    },
    version: {
      type: String,
      required: true,
    },
    contentType: {
      type: String,
      required: true,
      enum: ["image/png", "image/x-icon"],
    },
    data: {
      type: Buffer,
      required: true,
    },
    size: {
      type: Number,
      required: true,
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

siteFaviconSchema.index(
  { instituteId: 1, version: 1 },
  {
    unique: true,
    name: "site_favicon_institute_version_unique",
  }
);

export default mongoose.model("SiteFavicon", siteFaviconSchema);
