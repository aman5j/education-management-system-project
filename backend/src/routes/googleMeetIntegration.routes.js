import express from "express";

import {
  disconnectGoogleMeet,
  getGoogleMeetStatus,
  handleGoogleMeetOAuthCallback,
  initiateGoogleMeetOAuth,
  launchGoogleMeetOAuth,
} from "../controllers/googleMeetIntegration.controller.js";
import {
  authenticate,
  authorizeRoles,
} from "../middleware/auth.middleware.js";

// Browser navigation and Google callback routes run BEFORE resolveInstitute.
// Ownership is derived solely from the server-side single-use OAuth state/ticket.
export const googleMeetOAuthRouter = express.Router();

googleMeetOAuthRouter.get("/oauth/launch", launchGoogleMeetOAuth);
googleMeetOAuthRouter.get("/oauth/callback", handleGoogleMeetOAuthCallback);

// Authenticated institute-admin routes run AFTER resolveInstitute.
const googleMeetIntegrationRouter = express.Router();

googleMeetIntegrationRouter.use(authenticate);
googleMeetIntegrationRouter.use(authorizeRoles("admin"));

googleMeetIntegrationRouter.get("/status", getGoogleMeetStatus);
googleMeetIntegrationRouter.post("/oauth/initiate", initiateGoogleMeetOAuth);
googleMeetIntegrationRouter.post("/disconnect", disconnectGoogleMeet);

export default googleMeetIntegrationRouter;
