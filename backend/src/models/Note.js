import mongoose from "mongoose";

const noteAttachmentSchema = new mongoose.Schema(
  {
    originalName: {
      type: String,
      required: true,
      trim: true,
    },
    storedName: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
    },
    fileSize: {
      type: Number,
      required: true,
      min: 0,
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const noteSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 200,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: "",
    },

    course_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      index: true,
    },

    // Optional: a note can belong to the whole course.
    subject_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      default: null,
      index: true,
    },

    attachments: {
      type: [noteAttachmentSchema],
      default: [],
    },

    status: {
      type: String,
      enum: ["Draft", "Published"],
      default: "Draft",
      index: true,
    },

    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Institute",
      required: false,
      index: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    publishedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

noteSchema.index({
  course_id: 1,
  subject_id: 1,
  status: 1,
});

noteSchema.index({
  createdAt: -1,
});

// ==========================================
// Institute ownership metadata
// Added by EMS Institute Ownership Phase
// ==========================================
// noteSchema.add({
//   instituteId: {
//     type: mongoose.Schema.Types.ObjectId,
//     default: null,
//   },
// });

noteSchema.index({ instituteId: 1, createdAt: -1 });

noteSchema.index({
  instituteId: 1,
  course_id: 1,
  subject_id: 1,
  status: 1,
});

const Note = mongoose.model("Note", noteSchema);

export default Note;