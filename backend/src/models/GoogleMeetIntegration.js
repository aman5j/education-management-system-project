import mongoose from "mongoose";

const { Schema } = mongoose;

export const GOOGLE_MEET_INTEGRATION_STATUSES = Object.freeze([
  "disconnected",
  "connecting",
  "connected",
  "reconnect_required",
  "error",
]);

const googleMeetIntegrationSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: [true, "instituteId is required."],
      immutable: true,
    },

    provider: {
      type: String,
      enum: ["google_meet"],
      default: "google_meet",
      required: true,
      immutable: true,
    },

    status: {
      type: String,
      enum: {
        values: GOOGLE_MEET_INTEGRATION_STATUSES,
        message: "Invalid Google Meet integration status: {VALUE}.",
      },
      default: "disconnected",
      required: true,
      index: true,
    },

    connectedGoogleEmail: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 254,
      default: "",
    },

    connectedGoogleSub: {
      type: String,
      trim: true,
      maxlength: 255,
      default: "",
      select: false,
    },

    grantedScopes: {
      type: [String],
      default: [],
    },

    encryptedRefreshToken: {
      type: String,
      default: "",
      select: false,
    },

    tokenIv: {
      type: String,
      default: "",
      select: false,
    },

    tokenAuthTag: {
      type: String,
      default: "",
      select: false,
    },

    encryptionKeyVersion: {
      type: Number,
      default: 1,
      min: 1,
      select: false,
    },

    connectedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    connectedAt: {
      type: Date,
      default: null,
    },

    disconnectedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    disconnectedAt: {
      type: Date,
      default: null,
    },

    lastTokenRefreshAt: {
      type: Date,
      default: null,
    },

    lastErrorCode: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },

    lastErrorMessage: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

googleMeetIntegrationSchema.index(
  { instituteId: 1 },
  {
    unique: true,
    name: "uniq_google_meet_integration_institute",
  }
);

export const getGoogleMeetIntegrationModel = (
  connection = mongoose.connection
) =>
  connection.models.GoogleMeetIntegration ||
  connection.model("GoogleMeetIntegration", googleMeetIntegrationSchema);

const GoogleMeetIntegration = getGoogleMeetIntegrationModel(mongoose.connection);

export default GoogleMeetIntegration;
