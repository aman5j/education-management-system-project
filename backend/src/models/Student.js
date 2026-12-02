import mongoose from "mongoose";

const studentSchema = new mongoose.Schema(
  {
    // ==========================================
    // ROLL NUMBER
    // ==========================================

    rollNo: {
      type: String,
      sparse: true,
      trim: true,
      required: true,
    },

    // ==========================================
    // PERSONAL INFORMATION
    // ==========================================

    firstName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },

    surname: {
      type: String,
      default: "",
      trim: true,
      maxlength: 80,
    },

    fatherName: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    motherName: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },

    relationship: {
      type: String,
      default: "Father",
      trim: true,
      maxlength: 50,
    },

    dob: {
      type: Date,
      default: null,
    },

    gender: {
      type: String,
      enum: [
        "Male",
        "Female",
        "Other",
        "",
      ],
      default: "",
    },

    // ==========================================
    // CONTACT INFORMATION
    // ==========================================

    mobile: {
      type: String,
      required: true,
      trim: true,
      maxlength: 20,
    },

    alternateMobile: {
      type: String,
      default: "",
      trim: true,
      maxlength: 20,
    },


    email: {
      type: String,
      required: [true, "Student email is required."],
      lowercase: true,
      trim: true,
      maxlength: 150,
      match: [
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
        "Please provide a valid student email address.",
      ],
    },



    address: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },

    pincode: {
      type: String,
      default: "",
      trim: true,
      maxlength: 10,
    },

    // ==========================================
    // PROFILE IMAGE
    // ==========================================

    profileImage: {
      type: String,
      default: "",
    },

    // ==========================================
    // SIGNATURE
    // ==========================================

    signature: {
      type: String,
      default: "",
    },

    // ==========================================
    // STUDENT DOCUMENTS
    // ==========================================
    //
    // Multiple documents can be stored for one
    // student.
    //
    // Example:
    // Aadhaar.pdf
    // 10th-MarkSheet.pdf
    // 12th-MarkSheet.pdf
    // Transfer-Certificate.pdf
    //
    // Actual files will be stored on the server
    // or cloud storage later.
    //
    // MongoDB stores only document metadata.
    // ==========================================

    uploadDocument: {
      type: [
        {
          originalName: {
            type: String,
            required: true,
            trim: true,
          },

          fileName: {
            type: String,
            required: true,
            trim: true,
          },

          filePath: {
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
      ],

      default: [],
    },


    // ==========================================
    // STATUS
    // ==========================================

    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
      index: true,
    },

    // ==========================================
    // CERTIFICATE OPTIONS
    // ==========================================

    showFatherName: {
      type: Boolean,
      default: true,
    },

    showSurname: {
      type: Boolean,
      default: true,
    },
  },

  {
    timestamps: true,
  }
);

// ==========================================
// TEXT SEARCH INDEX
// ==========================================

// ==========================================
// Institute ownership metadata
// ==========================================
studentSchema.add({
  instituteId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
  },
});

studentSchema.index({
  firstName: "text",
  surname: "text",
  fatherName: "text",
  mobile: "text",
  email: "text",
  rollNo: "text",
});

studentSchema.index({ instituteId: 1, rollNo: 1 }, { unique: true, name: "institute_rollNo_unique" });
studentSchema.index({ instituteId: 1, email: 1 }, { unique: true, name: "institute_email_unique" });



// ==========================================
// MODEL
// ==========================================

const Student = mongoose.model(
  "Student",
  studentSchema
);

export default Student;
