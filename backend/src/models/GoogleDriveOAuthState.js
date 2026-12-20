
import mongoose from "mongoose";

const googleDriveOAuthStateSchema = new mongoose.Schema(
  {
    stateHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },

    instituteId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
      index: true,
    },

    adminUserId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    returnOrigin: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },

    codeVerifierCiphertext: {
      type: String,
      required: true,
      select: false,
    },

    codeVerifierIv: {
      type: String,
      required: true,
      select: false,
    },

    codeVerifierAuthTag: {
      type: String,
      required: true,
      select: false,
    },

    encryptionVersion: {
      type: Number,
      required: true,
      select: false,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    consumedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

googleDriveOAuthStateSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    name: "ttl_google_drive_oauth_state",
  }
);

googleDriveOAuthStateSchema.index(
  { instituteId: 1, adminUserId: 1, createdAt: -1 },
  {
    name: "google_drive_oauth_state_owner_lookup",
  }
);

const GoogleDriveOAuthState =
  mongoose.models.GoogleDriveOAuthState ||
  mongoose.model(
    "GoogleDriveOAuthState",
    googleDriveOAuthStateSchema
  );

export default GoogleDriveOAuthState;
