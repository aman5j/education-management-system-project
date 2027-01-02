import mongoose from "mongoose";

export const MAX_ACADEMIC_CALENDAR_PDF_SIZE =
  10 * 1024 * 1024;

export const ACADEMIC_CALENDAR_ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

const websiteAcademicCalendarSchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      immutable: true,
    },

    // Existing field retained for database compatibility.
    // Stores the uploaded PDF or image binary.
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
      enum: ACADEMIC_CALENDAR_ALLOWED_TYPES,
      required: true,
    },

    fileSizeBytes: {
      type: Number,
      required: true,
      min: 1,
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