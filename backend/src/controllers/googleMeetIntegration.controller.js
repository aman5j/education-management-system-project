import {
  GoogleOAuthError,
  OAUTH_BINDING_COOKIE_NAME,
  disconnectGoogleMeetService,
  getBindingCookieOptions,
  getClearBindingCookieOptions,
  getGoogleMeetStatusService,
  handleGoogleMeetOAuthCallbackService,
  initiateGoogleMeetOAuthService,
  launchGoogleMeetOAuthService,
  resolveSafeCallbackErrorRedirect,
  resolveValidatedReturnOrigin,
} from "../services/liveClass/googleOAuth.service.js";
import {
  LiveClassPolicyError,
  requireTrustedInstituteId,
} from "../services/liveClass/liveClassPolicy.service.js";
import { TokenCryptoError } from "../services/liveClass/tokenCrypto.service.js";

const handleGoogleMeetError = (res, error, next) => {
  if (
    error instanceof GoogleOAuthError ||
    error instanceof TokenCryptoError ||
    error instanceof LiveClassPolicyError
  ) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message,
      code: error.code,
    });
  }

  return next(error);
};

export const getGoogleMeetStatus = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const integration = await getGoogleMeetStatusService({ instituteId });

    return res.status(200).json({
      success: true,
      data: { integration },
    });
  } catch (error) {
    return handleGoogleMeetError(res, error, next);
  }
};

export const initiateGoogleMeetOAuth = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const returnOrigin = resolveValidatedReturnOrigin(req);

    const data = await initiateGoogleMeetOAuthService({
      instituteId,
      adminUser: req.user,
      returnOrigin,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleGoogleMeetError(res, error, next);
  }
};

export const launchGoogleMeetOAuth = async (req, res, next) => {
  try {
    const { authorizationUrl, clientBindingNonce } =
      await launchGoogleMeetOAuthService({
        ticket: req.query.ticket,
      });

    res.cookie(
      OAUTH_BINDING_COOKIE_NAME,
      clientBindingNonce,
      getBindingCookieOptions()
    );

    return res.redirect(302, authorizationUrl);
  } catch (error) {
    return handleGoogleMeetError(res, error, next);
  }
};

export const handleGoogleMeetOAuthCallback = async (req, res, next) => {
  try {
    const bindingNonce = req.cookies?.[OAUTH_BINDING_COOKIE_NAME] || "";

    const { redirectUrl } = await handleGoogleMeetOAuthCallbackService({
      state: req.query.state,
      code: req.query.code,
      error: req.query.error,
      bindingNonce,
    });

    res.clearCookie(OAUTH_BINDING_COOKIE_NAME, getClearBindingCookieOptions());

    return res.redirect(302, redirectUrl);
  } catch (error) {
    if (String(req.headers.accept || "").includes("text/html")) {
      const fallbackRedirect = await resolveSafeCallbackErrorRedirect({
        state: req.query.state,
        reason: error?.code || "oauth_error",
      }).catch(() => null);

      if (fallbackRedirect) {
        return res.redirect(302, fallbackRedirect);
      }
    }

    return handleGoogleMeetError(res, error, next);
  }
};

export const disconnectGoogleMeet = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const integration = await disconnectGoogleMeetService({
      instituteId,
      adminUserId: req.user?._id,
    });

    return res.status(200).json({
      success: true,
      message: "Google Meet integration disconnected.",
      data: { integration },
    });
  } catch (error) {
    return handleGoogleMeetError(res, error, next);
  }
};
