
import mongoose from "mongoose";

const { Schema } = mongoose;

const DOCUMENT_TYPES = [
  "paymentReceipt",
  "admissionForm",
  "studentIdCard",
  "hallTicket",
  "marksheet",
  "invoice",
];

const documentDesignSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: true,
      index: true,
    },

    documentType: {
      type: String,
      enum: DOCUMENT_TYPES,
      required: true,
      immutable: true,
    },

    name: {
      type: String,
      required: [true, "Document design name is required."],
      trim: true,
      minlength: 2,
      maxlength: 100,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    orientation: {
      type: String,
      enum: ["landscape", "portrait"],
      default: "portrait",
      required: true,
    },

    canvas: {
      width: {
        type: Number,
        required: true,
        min: 100,
        max: 5000,
      },
      height: {
        type: Number,
        required: true,
        min: 100,
        max: 5000,
      },
    },

    // Generic Fabric.js layout.
    // Document-specific data and issuance are handled by their own modules.
    layout: {
      type: Schema.Types.Mixed,
      default: () => ({
        fabric: {
          objects: [],
        },
        backgroundColor: "#ffffff",
      }),
    },

    status: {
      type: String,
      enum: ["Draft", "Active"],
      default: "Draft",
      required: true,
    },

    isDefault: {
      type: Boolean,
      default: false,
    },

    version: {
      type: Number,
      default: 1,
      min: 1,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "documentdesigns",
  }
);

// Names are unique only within an institute and document type.
documentDesignSchema.index(
  {
    instituteId: 1,
    documentType: 1,
    name: 1,
  },
  {
    unique: true,
    name: "uniq_document_design_name_per_institute_type",
  }
);

// Each institute can have one default design per document type.
documentDesignSchema.index(
  {
    instituteId: 1,
    documentType: 1,
    isDefault: 1,
  },
  {
    unique: true,
    name: "uniq_default_document_design_per_institute_type",
    partialFilterExpression: {
      isDefault: true,
    },
  }
);

documentDesignSchema.index(
  {
    instituteId: 1,
    documentType: 1,
    status: 1,
    updatedAt: -1,
  },
  {
    name: "document_design_dashboard_lookup",
  }
);

const DocumentDesign =
  mongoose.models.DocumentDesign ||
  mongoose.model("DocumentDesign", documentDesignSchema);

export default DocumentDesign;

export { DOCUMENT_TYPES };
