
import mongoose from "mongoose";

const websiteBannerImageSchema = new mongoose.Schema(
  {
    version: {
      type: String,
      required: true,
      unique: true,
    },
    contentType: {
      type: String,
      required: true,
      enum: ["image/jpeg", "image/png", "image/webp"],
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

export default 
// ==========================================
// Institute ownership metadata
// Added by EMS Institute Ownership Phase
// ==========================================
websiteBannerImageSchema.add({
  instituteId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
});
mongoose.model(
  "WebsiteBannerImage",
  websiteBannerImageSchema
);
