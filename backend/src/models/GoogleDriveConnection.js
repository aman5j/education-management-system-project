
import mongoose from "mongoose";

const googleDriveConnectionSchema = new mongoose.Schema(
  {
    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
      index: true,
    },

    connectedAccountEmail: {
      type: String,
      default: "",
      lowercase: true,
      trim: true,
      maxlength: 254,
    },

    refreshTokenCiphertext: {
      type: String,
      default: null,
      select: false,
    },

    refreshTokenIv: {
      type: String,
      default: null,
      select: false,
    },

    refreshTokenAuthTag: {
      type: String,
      default: null,
      select: false,
    },

    encryptionVersion: {
      type: Number,
      default: null,
      select: false,
    },

    grantedScopes: {
      type: [String],
      default: [],
    },

    connectionStatus: {
      type: String,
      enum: [
        "connected",
        "disconnected",
        "reconnect_required",
        "error",
      ],
      default: "disconnected",
      index: true,
    },

    connectedAt: {
      type: Date,
      default: null,
    },

    disconnectedAt: {
      type: Date,
      default: null,
    },

    lastCheckedAt: {
      type: Date,
      default: null,
    },

    lastErrorCode: {
      type: String,
      default: "",
      maxlength: 100,
    },

    lastErrorMessage: {
      type: String,
      default: "",
      maxlength: 500,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

googleDriveConnectionSchema.index(
  { instituteId: 1 },
  {
    unique: true,
    name: "uniq_google_drive_connection_per_institute",
  }
);

const GoogleDriveConnection =
  mongoose.models.GoogleDriveConnection ||
  mongoose.model(
    "GoogleDriveConnection",
    googleDriveConnectionSchema
  );

export default GoogleDriveConnection;
