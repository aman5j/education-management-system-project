import {
  archiveLecture,
  assertNoRestrictedLectureFields,
  createLecture,
  deleteDraftLecture,
  getLectureById,
  listLectures,
  publishLecture,
  unpublishLecture,
  updateLecture,
} from "../services/lecture/lecture.service.js";

const sendError = (res, status, message, code) =>
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  });

const handleLectureError = (error, res, next) => {
  if (error?.name === "LectureError") {
    return sendError(
      res,
      error.statusCode || 400,
      error.message,
      error.code
    );
  }

  if (error?.name === "ValidationError") {
    return sendError(res, 400, "Validation failed.", "LECTURE_VALIDATION_ERROR");
  }

  return next(error);
};

const getTrustedContext = (req, res) => {
  const instituteId = req.institute?.instituteId;
  const user = req.user;

  if (!instituteId || !user?._id) {
    sendError(
      res,
      400,
      "A valid authenticated institute session is required.",
      "LECTURE_SESSION_REQUIRED"
    );
    return null;
  }

  return { instituteId, user };
};

// POST /api/lectures
export const createLectureHandler = async (req, res, next) => {
  try {
    const context = getTrustedContext(req, res);
    if (!context) return undefined;

    assertNoRestrictedLectureFields(req.body, req.query);

    const lecture = await createLecture({
      instituteId: context.instituteId,
      user: context.user,
      payload: req.body,
    });

    return res.status(201).json({
      success: true,
      data: { lecture },
    });
  } catch (error) {
    return handleLectureError(error, res, next);
  }
};

// GET /api/lectures
export const listLecturesHandler = async (req, res, next) => {
  try {
    const context = getTrustedContext(req, res);
    if (!context) return undefined;

    const result = await listLectures({
      instituteId: context.instituteId,
      user: context.user,
      query: req.query,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return handleLectureError(error, res, next);
  }
};

// GET /api/lectures/:id
export const getLectureByIdHandler = async (req, res, next) => {
  try {
    const context = getTrustedContext(req, res);
    if (!context) return undefined;

    assertNoRestrictedLectureFields({}, req.query);

    const lecture = await getLectureById({
      instituteId: context.instituteId,
      user: context.user,
      lectureId: req.params?.id,
    });

    return res.status(200).json({
      success: true,
      data: { lecture },
    });
  } catch (error) {
    return handleLectureError(error, res, next);
  }
};

// PUT /api/lectures/:id
export const updateLectureHandler = async (req, res, next) => {
  try {
    const context = getTrustedContext(req, res);
    if (!context) return undefined;

    assertNoRestrictedLectureFields(req.body, req.query);

    const lecture = await updateLecture({
      instituteId: context.instituteId,
      user: context.user,
      lectureId: req.params?.id,
      payload: req.body,
    });

    return res.status(200).json({
      success: true,
      data: { lecture },
    });
  } catch (error) {
    return handleLectureError(error, res, next);
  }
};

// PATCH /api/lectures/:id/publish
export const publishLectureHandler = async (req, res, next) => {
  try {
    const context = getTrustedContext(req, res);
    if (!context) return undefined;

    assertNoRestrictedLectureFields({}, req.query);

    const lecture = await publishLecture({
      instituteId: context.instituteId,
      user: context.user,
      lectureId: req.params?.id,
    });

    return res.status(200).json({
      success: true,
      data: { lecture },
    });
  } catch (error) {
    return handleLectureError(error, res, next);
  }
};

// PATCH /api/lectures/:id/unpublish
export const unpublishLectureHandler = async (req, res, next) => {
  try {
    const context = getTrustedContext(req, res);
    if (!context) return undefined;

    assertNoRestrictedLectureFields({}, req.query);

    const lecture = await unpublishLecture({
      instituteId: context.instituteId,
      user: context.user,
      lectureId: req.params?.id,
    });

    return res.status(200).json({
      success: true,
      data: { lecture },
    });
  } catch (error) {
    return handleLectureError(error, res, next);
  }
};

// PATCH /api/lectures/:id/archive
export const archiveLectureHandler = async (req, res, next) => {
  try {
    const context = getTrustedContext(req, res);
    if (!context) return undefined;

    assertNoRestrictedLectureFields({}, req.query);

    const lecture = await archiveLecture({
      instituteId: context.instituteId,
      user: context.user,
      lectureId: req.params?.id,
    });

    return res.status(200).json({
      success: true,
      data: { lecture },
    });
  } catch (error) {
    return handleLectureError(error, res, next);
  }
};

// DELETE /api/lectures/:id
export const deleteLectureHandler = async (req, res, next) => {
  try {
    const context = getTrustedContext(req, res);
    if (!context) return undefined;

    assertNoRestrictedLectureFields({}, req.query);

    const result = await deleteDraftLecture({
      instituteId: context.instituteId,
      user: context.user,
      lectureId: req.params?.id,
    });

    return res.status(200).json({
      success: true,
      message: result.message,
      data: { deletedId: result.deletedId },
    });
  } catch (error) {
    return handleLectureError(error, res, next);
  }
};
