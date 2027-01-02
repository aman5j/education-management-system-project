
import mongoose from "mongoose";

export const MAX_ACADEMIC_CALENDAR_PDF_SIZE =
  10 * 1024 * 1024;

const websiteAcademicCalendarSchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      immutable: true,
    },

    pdfData: {
      type: Buffer,
      required: true,
      select: false,
    },

    originalFileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },

    contentType: {
      type: String,
      enum: ["application/pdf"],
      default: "application/pdf",
      required: true,
    },

    fileSizeBytes: {
      type: Number,
      required: true,
      min: 100,
      max: MAX_ACADEMIC_CALENDAR_PDF_SIZE,
    },

    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "websiteacademiccalendars",
  }
);

// Only one current academic calendar per institute.
websiteAcademicCalendarSchema.index(
  { instituteId: 1 },
  {
    unique: true,
    name: "uniq_academic_calendar_per_institute",
  }
);

export default mongoose.model(
  "WebsiteAcademicCalendar",
  websiteAcademicCalendarSchema
);
