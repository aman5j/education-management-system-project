import { Readable } from "node:stream";

import StudentLectureProgress from "../models/StudentLectureProgress.js";
import {
  createStudentPlaybackSession,
  getStudentLectureById,
  listStudentLectures,
  openAuthorizedHlsAsset,
  openAuthorizedLectureStream,
} from "../services/lecture/studentLecture.service.js";
import {
  assertNoRestrictedProgressFields,
  getStudentLectureProgress,
  upsertStudentLectureProgress,
} from "../services/lecture/lectureProgress.service.js";

const sendError = (res, status, message, code) =>
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  });

const handleStudentLectureError = (error, res, next) => {
  if (
    error?.name === "LectureError" ||
    error?.name === "GoogleDriveError" ||
    error?.name === "HlsError"
  ) {
    if (error.statusCode === 416) {
      if (error.totalSize !== null && error.totalSize !== undefined) {
        res.set("Content-Range", `bytes */${error.totalSize}`);
      }
      return sendError(res, 416, error.message, error.code);
    }

    return sendError(
      res,
      error.statusCode || 400,
      error.message,
      error.code
    );
  }

  return next(error);
};

const rejectClientTenantOverrides = (req, res) => {
  if (
    req.query?.instituteId !== undefined ||
    req.query?.studentId !== undefined ||
    req.body?.instituteId !== undefined ||
    req.body?.studentId !== undefined
  ) {
    sendError(
      res,
      400,
      "Client-supplied instituteId or studentId is not permitted.",
      "STUDENT_LECTURE_OVERRIDE_NOT_ALLOWED"
    );
    return true;
  }

  return false;
};

// GET /api/student/lectures
export const listStudentLecturesHandler = async (req, res, next) => {
  try {
    if (rejectClientTenantOverrides(req, res)) return undefined;

    const instituteId = req.institute?.instituteId;
    if (!instituteId || !req.user?._id) {
      return sendError(
        res,
        400,
        "A valid student institute session is required.",
        "STUDENT_SESSION_REQUIRED"
      );
    }

    const result = await listStudentLectures({
      instituteId,
      user: req.user,
      query: req.query,
      progressModel: StudentLectureProgress,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleStudentLectureError(error, res, next);
  }
};

// GET /api/student/lectures/:id
export const getStudentLectureByIdHandler = async (req, res, next) => {
  try {
    if (rejectClientTenantOverrides(req, res)) return undefined;

    const instituteId = req.institute?.instituteId;
    if (!instituteId || !req.user?._id) {
      return sendError(
        res,
        400,
        "A valid student institute session is required.",
        "STUDENT_SESSION_REQUIRED"
      );
    }

    const lecture = await getStudentLectureById({
      instituteId,
      user: req.user,
      lectureId: req.params?.id,
    });

    return res.status(200).json({
      success: true,
      data: { lecture },
    });
  } catch (error) {
    return handleStudentLectureError(error, res, next);
  }
};

// GET /api/student/lectures/:id/progress
export const getStudentLectureProgressHandler = async (req, res, next) => {
  try {
    if (rejectClientTenantOverrides(req, res)) return undefined;
    assertNoRestrictedProgressFields({}, req.query);

    const instituteId = req.institute?.instituteId;
    if (!instituteId || !req.user?._id) {
      return sendError(
        res,
        400,
        "A valid student institute session is required.",
        "STUDENT_SESSION_REQUIRED"
      );
    }

    const progress = await getStudentLectureProgress({
      instituteId,
      user: req.user,
      lectureId: req.params?.id,
    });

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      data: { progress },
    });
  } catch (error) {
    return handleStudentLectureError(error, res, next);
  }
};

// PATCH /api/student/lectures/:id/progress
export const updateStudentLectureProgressHandler = async (req, res, next) => {
  try {
    if (rejectClientTenantOverrides(req, res)) return undefined;
    assertNoRestrictedProgressFields(req.body, req.query);

    const instituteId = req.institute?.instituteId;
    if (!instituteId || !req.user?._id) {
      return sendError(
        res,
        400,
        "A valid student institute session is required.",
        "STUDENT_SESSION_REQUIRED"
      );
    }

    const progress = await upsertStudentLectureProgress({
      instituteId,
      user: req.user,
      lectureId: req.params?.id,
      payload: req.body,
    });

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      data: { progress },
    });
  } catch (error) {
    return handleStudentLectureError(error, res, next);
  }
};

// POST /api/student/lectures/:id/playback-session
export const createPlaybackSessionHandler = async (req, res, next) => {
  try {
    if (rejectClientTenantOverrides(req, res)) return undefined;

    const instituteId = req.institute?.instituteId;
    if (!instituteId || !req.user?._id) {
      return sendError(
        res,
        400,
        "A valid student institute session is required.",
        "STUDENT_SESSION_REQUIRED"
      );
    }

    const session = await createStudentPlaybackSession({
      instituteId,
      user: req.user,
      lectureId: req.params?.id,
    });

    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");

    return res.status(200).json({
      success: true,
      data: session,
    });
  } catch (error) {
    return handleStudentLectureError(error, res, next);
  }
};

// GET / HEAD /api/student/lectures/:id/stream?ticket=...
export const streamStudentLectureHandler = async (req, res, next) => {
  const abortController = new AbortController();
  let nodeStream = null;
  let clientClosed = false;

  const cleanup = () => {
    if (res.writableEnded) return;
    clientClosed = true;
    abortController.abort();
    if (nodeStream && !nodeStream.destroyed) {
      nodeStream.destroy();
    }
  };

  res.on("close", cleanup);

  try {
    const instituteId = req.institute?.instituteId;
    if (!instituteId) {
      return sendError(
        res,
        400,
        "A valid institute context is required.",
        "LECTURE_INSTITUTE_REQUIRED"
      );
    }

    const isHead = req.method === "HEAD";
    const result = await openAuthorizedLectureStream({
      instituteId,
      lectureId: req.params?.id,
      ticket: req.query?.ticket,
      rangeHeader: req.get?.("range") || "",
      isHead,
      signal: abortController.signal,
    });

    if (clientClosed) return undefined;

    res.status(result.statusCode);
    for (const [headerName, headerValue] of Object.entries(result.headers)) {
      res.set(headerName, headerValue);
    }

    if (isHead || !result.upstreamBody) {
      return res.end();
    }

    nodeStream =
      typeof result.upstreamBody.getReader === "function"
        ? Readable.fromWeb(result.upstreamBody)
        : result.upstreamBody;

    nodeStream.on("error", () => {
      if (!res.headersSent) {
        sendError(
          res,
          502,
          "Stream error while reading video content.",
          "PLAYBACK_STREAM_ERROR"
        );
      } else if (!res.destroyed) {
        res.destroy();
      }
    });

    nodeStream.pipe(res);
    return undefined;
  } catch (error) {
    if (clientClosed || error?.code === "GOOGLE_DRIVE_STREAM_ABORTED") {
      return undefined;
    }

    if (res.headersSent) {
      if (!res.destroyed) res.destroy();
      return undefined;
    }

    return handleStudentLectureError(error, res, next);
  }
};

const handleHlsRequest = async ({ req, res, next, isMaster }) => {
  const abortController = new AbortController();
  let nodeStream = null;
  let clientClosed = false;

  const cleanup = () => {
    if (res.writableEnded) return;
    clientClosed = true;
    abortController.abort();
    if (nodeStream && !nodeStream.destroyed) {
      nodeStream.destroy();
    }
  };

  res.on("close", cleanup);

  try {
    const instituteId = req.institute?.instituteId;
    if (!instituteId) {
      return sendError(
        res,
        400,
        "A valid institute context is required.",
        "LECTURE_INSTITUTE_REQUIRED"
      );
    }

    const result = await openAuthorizedHlsAsset({
      instituteId,
      lectureId: req.params?.id,
      ticket: req.query?.ticket,
      isMaster,
      rendition: req.params?.rendition || "",
      asset: req.params?.asset || "",
      signal: abortController.signal,
    });

    if (clientClosed) return undefined;

    res.status(result.statusCode);
    for (const [headerName, headerValue] of Object.entries(result.headers)) {
      res.set(headerName, headerValue);
    }

    if (result.textBody !== null && result.textBody !== undefined) {
      return res.send(result.textBody);
    }

    if (!result.upstreamBody) {
      return res.end();
    }

    nodeStream =
      typeof result.upstreamBody.getReader === "function"
        ? Readable.fromWeb(result.upstreamBody)
        : result.upstreamBody;

    nodeStream.on("error", () => {
      if (!res.headersSent) {
        sendError(res, 502, "Stream error while reading HLS segment.", "HLS_STREAM_ERROR");
      } else if (!res.destroyed) {
        res.destroy();
      }
    });

    nodeStream.pipe(res);
    return undefined;
  } catch (error) {
    if (clientClosed) return undefined;
    if (res.headersSent) {
      if (!res.destroyed) res.destroy();
      return undefined;
    }
    return handleStudentLectureError(error, res, next);
  }
};

// GET /api/student/lectures/:id/hls/master.m3u8?ticket=...
export const streamStudentHlsMasterHandler = (req, res, next) =>
  handleHlsRequest({ req, res, next, isMaster: true });

// GET /api/student/lectures/:id/hls/:rendition/:asset?ticket=...
export const streamStudentHlsAssetHandler = (req, res, next) =>
  handleHlsRequest({ req, res, next, isMaster: false });
