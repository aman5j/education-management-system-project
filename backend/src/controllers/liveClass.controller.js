import {
  cancelLiveClassService,
  createLiveClassService,
  endLiveClassService,
  getAcademicOptionsService,
  getFacultyAudienceOptionsService,
  getFacultyOptionsService,
  getLiveClassByIdService,
  getLiveClassSummaryService,
  getPlatformOptionsService,
  getStudentLiveClassByIdService,
  getStudentLiveClassSummaryService,
  getStudentOptionsService,
  joinLiveClassService,
  joinStudentLiveClassService,
  listLiveClassesService,
  listStudentLiveClassesService,
  moveLiveClassToDraftService,
  retryLiveClassProvisioningService,
  scheduleLiveClassService,
  startLiveClassService,
  updateLiveClassService,
} from "../services/liveClass/liveClass.service.js";
import { GoogleMeetClientError } from "../services/liveClass/googleMeetClient.service.js";
import { GoogleOAuthError } from "../services/liveClass/googleOAuth.service.js";
import {
  LiveClassPolicyError,
  requireTrustedInstituteId,
} from "../services/liveClass/liveClassPolicy.service.js";
import { LiveClassProviderError } from "../services/liveClass/providerAdapter.js";
import { TokenCryptoError } from "../services/liveClass/tokenCrypto.service.js";

const handleLiveClassError = (res, error, next) => {
  if (
    error instanceof LiveClassPolicyError ||
    error instanceof LiveClassProviderError ||
    error instanceof GoogleMeetClientError ||
    error instanceof GoogleOAuthError ||
    error instanceof TokenCryptoError
  ) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message,
      code: error.code,
    });
  }

  return next(error);
};

export const getLiveClassSummary = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const summary = await getLiveClassSummaryService({
      instituteId,
      user: req.user,
    });

    return res.status(200).json({
      success: true,
      data: { summary },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const getLiveClassFacultyOptions = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await getFacultyOptionsService({
      instituteId,
      user: req.user,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const getLiveClassPlatformOptions = async (req, res, next) => {
  try {
    requireTrustedInstituteId(req);
    const data = await getPlatformOptionsService();

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const getLiveClassAcademicOptions = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await getAcademicOptionsService({ instituteId });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const getLiveClassStudentOptions = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await getStudentOptionsService({
      instituteId,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const getLiveClassFacultyAudienceOptions = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await getFacultyAudienceOptionsService({
      instituteId,
      user: req.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const listLiveClasses = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await listLiveClassesService({
      instituteId,
      user: req.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const getLiveClassById = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await getLiveClassByIdService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const createLiveClass = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await createLiveClassService({
      instituteId,
      user: req.user,
      payload: req.body,
    });

    return res.status(201).json({
      success: true,
      message:
        liveClass.status === "Scheduled"
          ? "Live class scheduled successfully."
          : "Live class saved as draft.",
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const updateLiveClass = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await updateLiveClassService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
      payload: req.body,
    });

    return res.status(200).json({
      success: true,
      message: "Live class updated successfully.",
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const scheduleLiveClass = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await scheduleLiveClassService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      message: "Live class scheduled successfully.",
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const moveLiveClassToDraft = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await moveLiveClassToDraftService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      message: "Live class moved back to draft.",
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const cancelLiveClass = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await cancelLiveClassService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
      cancellationReason: req.body?.cancellationReason,
    });

    return res.status(200).json({
      success: true,
      message: "Live class cancelled successfully.",
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const provisionLiveClassMeeting = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await retryLiveClassProvisioningService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
      confirmOrphanRisk: req.body?.confirmOrphanRisk === true,
    });

    return res.status(200).json({
      success: true,
      message: "Google Meet space provisioned successfully.",
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const startLiveClass = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await startLiveClassService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      message: data.meetingSession?.alreadyLive
        ? "Rejoined active live class session."
        : "Live class started successfully.",
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const joinLiveClass = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await joinLiveClassService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      message: "Meeting link ready.",
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const endLiveClass = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await endLiveClassService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      message:
        liveClass.meetingMode === "manual"
          ? "Live class marked as completed in EMS. Note: ending the EMS session does not terminate the external meeting."
          : "Live class marked as completed in EMS. Note: ending the EMS session does not disconnect an ongoing Google Meet call.",
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const getStudentLiveClassSummary = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const summary = await getStudentLiveClassSummaryService({
      instituteId,
      user: req.user,
    });

    return res.status(200).json({
      success: true,
      data: { summary },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const listStudentLiveClasses = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await listStudentLiveClassesService({
      instituteId,
      user: req.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const getStudentLiveClassById = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const liveClass = await getStudentLiveClassByIdService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      data: { liveClass },
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};

export const joinStudentLiveClass = async (req, res, next) => {
  try {
    const instituteId = requireTrustedInstituteId(req);
    const data = await joinStudentLiveClassService({
      instituteId,
      user: req.user,
      liveClassId: req.params.id,
    });

    return res.status(200).json({
      success: true,
      message: "Meeting link ready.",
      data,
    });
  } catch (error) {
    return handleLiveClassError(res, error, next);
  }
};
