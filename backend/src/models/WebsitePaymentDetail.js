
import mongoose from "mongoose";

const websitePaymentDetailSchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },

    paymentTypes: {
      type: [
        {
          type: String,
          enum: ["bank", "upi", "qr"],
        },
      ],
      required: true,
      validate: {
        validator: (items) =>
          Array.isArray(items) &&
          items.length >= 1 &&
          items.length <= 3 &&
          new Set(items).size === items.length,
        message: "Select at least one unique payment type.",
      },
    },

    bankDetails: {
      accountHolderName: {
        type: String,
        trim: true,
        maxlength: 120,
      },
      bankName: {
        type: String,
        trim: true,
        maxlength: 120,
      },
      accountNumber: {
        type: String,
        trim: true,
        maxlength: 34,
      },
      ifscCode: {
        type: String,
        trim: true,
        uppercase: true,
        maxlength: 11,
      },
      branchName: {
        type: String,
        trim: true,
        maxlength: 120,
      },
    },

    upiDetails: {
      upiId: {
        type: String,
        trim: true,
        lowercase: true,
        maxlength: 100,
      },
    },

    qrCodeData: {
      type: Buffer,
      default: undefined,
      select: false,
    },

    qrCodeContentType: {
      type: String,
      enum: ["image/png", "image/jpeg"],
      default: undefined,
    },

    qrCodeSize: {
      type: Number,
      default: undefined,
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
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

websitePaymentDetailSchema.index({
  instituteId: 1,
  createdAt: -1,
});

export default mongoose.model(
  "WebsitePaymentDetail",
  websitePaymentDetailSchema
);
