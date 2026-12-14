import mongoose from "mongoose";

const { Schema } = mongoose;

const googleOAuthStateSchema = new Schema(
  {
    instituteId: {
      type: Schema.Types.ObjectId,
      ref: "Institute",
      required: [true, "instituteId is required."],
      immutable: true,
      index: true,
    },

    initiatedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "initiatedByUserId is required."],
      immutable: true,
    },

    launchTicketHash: {
      type: String,
      required: [true, "launchTicketHash is required."],
      trim: true,
      immutable: true,
    },

    launchConsumedAt: {
      type: Date,
      default: null,
    },

    stateHash: {
      type: String,
      trim: true,
      default: undefined,
    },

    clientBindingHash: {
      type: String,
      trim: true,
      default: "",
    },

    codeVerifier: {
      type: String,
      required: [true, "codeVerifier is required."],
      select: false,
      immutable: true,
    },

    returnOrigin: {
      type: String,
      required: [true, "returnOrigin is required."],
      trim: true,
      immutable: true,
    },

    expiresAt: {
      type: Date,
      required: [true, "expiresAt is required."],
      immutable: true,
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

googleOAuthStateSchema.index(
  { launchTicketHash: 1 },
  {
    unique: true,
    name: "uniq_google_oauth_launch_ticket_hash",
  }
);

googleOAuthStateSchema.index(
  { stateHash: 1 },
  {
    unique: true,
    partialFilterExpression: {
      stateHash: { $type: "string" },
    },
    name: "uniq_google_oauth_state_hash",
  }
);

googleOAuthStateSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    name: "ttl_google_oauth_state_expiry",
  }
);

export const getGoogleOAuthStateModel = (connection = mongoose.connection) =>
  connection.models.GoogleOAuthState ||
  connection.model("GoogleOAuthState", googleOAuthStateSchema);

const GoogleOAuthState = getGoogleOAuthStateModel(mongoose.connection);

export default GoogleOAuthState;
