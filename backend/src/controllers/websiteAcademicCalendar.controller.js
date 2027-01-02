import WebsiteAcademicCalendar from "../models/WebsiteAcademicCalendar.js";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getInstituteId = (req) =>
  req.institute?.instituteId;

const sanitizeFileName = (value) => {
  return String(value || "academic-calendar")
    .split(/[\\/]/)
    .pop()
    .replace(/[\r\n]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 180);
};

const isValidDocument = (buffer, contentType) => {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    return false;
  }

  if (contentType === "application/pdf") {
    if (buffer.length < 100) return false;

    const header = buffer.subarray(0, 8).toString("ascii");
    const tail = buffer
      .subarray(Math.max(0, buffer.length - 2048))
      .toString("latin1");

    return header.startsWith("%PDF-") && tail.includes("%%EOF");
  }

  if (contentType === "image/jpeg") {
    return (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    );
  }

  if (contentType === "image/png") {
    return (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      )
    );
  }

  if (contentType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    );
  }

  return false;
};

const toCalendarMetadata = (record) => {
  if (!record) {
    return {
      available: false,
      fileName: "",
      fileSizeBytes: 0,
      contentType: "",
      updatedAt: null,
      previewUrl: "",
      downloadUrl: "",
    };
  }

  return {
    available: true,
    fileName: record.originalFileName,
    fileSizeBytes: record.fileSizeBytes,
    contentType: record.contentType,
    updatedAt: record.updatedAt,
    previewUrl: "/api/website-editor/academic-calendar/pdf",
    downloadUrl: "/api/website-editor/public/academic-calendar/download",
  };
};

// ADMIN: Get uploaded calendar metadata.
export const getWebsiteAcademicCalendar = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    const record = await WebsiteAcademicCalendar.findOne({ instituteId })
      .select("-pdfData")
      .lean();

    return res.status(200).json({
      success: true,
      data: { academicCalendar: toCalendarMetadata(record) },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Upload or replace PDF/image.
export const uploadWebsiteAcademicCalendar = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    if (!req.file?.buffer) {
      return sendError(res, 400, "Please select a valid Academic Calendar file.");
    }

    if (req.file.size > MAX_FILE_SIZE) {
      return sendError(res, 413, "Academic Calendar file cannot exceed 10 MB.");
    }

    const contentType = req.file.mimetype;

    if (
      !ALLOWED_TYPES.includes(contentType) ||
      !isValidDocument(req.file.buffer, contentType)
    ) {
      return sendError(
        res,
        400,
        "The uploaded file is not a valid PDF, JPG, PNG or WEBP document."
      );
    }

    const fileName = sanitizeFileName(req.file.originalname);

    const record = await WebsiteAcademicCalendar.findOneAndUpdate(
      { instituteId },
      {
        $set: {
          pdfData: req.file.buffer,
          originalFileName: fileName,
          contentType,
          fileSizeBytes: req.file.size,
          uploadedBy: req.user._id,
        },
        $setOnInsert: { instituteId },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      }
    ).select("-pdfData");

    return res.status(200).json({
      success: true,
      message: "Academic Calendar uploaded successfully.",
      data: { academicCalendar: toCalendarMetadata(record) },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Delete current calendar.
export const deleteWebsiteAcademicCalendar = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    const deleted = await WebsiteAcademicCalendar.findOneAndDelete({
      instituteId,
    });

    if (!deleted) {
      return sendError(res, 404, "Academic Calendar was not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Academic Calendar deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Preview stored PDF/image.
export const getWebsiteAcademicCalendarPdf = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    const record = await WebsiteAcademicCalendar.findOne({ instituteId })
      .select("+pdfData");

    if (!record?.pdfData) {
      return sendError(res, 404, "Academic Calendar file was not found.");
    }

    const buffer = Buffer.from(record.pdfData);

    if (!isValidDocument(buffer, record.contentType)) {
      return sendError(res, 500, "Stored Academic Calendar file is invalid.");
    }

    res.set({
      "Content-Type": record.contentType,
      "Content-Length": String(buffer.length),
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });

    return res.status(200).end(buffer);
  } catch (error) {
    next(error);
  }
};

// PUBLIC: Return availability and safe metadata.
export const getPublicWebsiteAcademicCalendar = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    const record = await WebsiteAcademicCalendar.findOne({ instituteId })
      .select("originalFileName fileSizeBytes contentType updatedAt")
      .lean();

    return res.status(200).json({
      success: true,
      data: { academicCalendar: toCalendarMetadata(record) },
    });
  } catch (error) {
    next(error);
  }
};

// PUBLIC: Download current institute PDF/image.
export const downloadPublicWebsiteAcademicCalendar = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    const record = await WebsiteAcademicCalendar.findOne({ instituteId })
      .select("+pdfData");

    if (!record?.pdfData) {
      return sendError(res, 404, "Academic Calendar is not available.");
    }

    const buffer = Buffer.from(record.pdfData);

    if (!isValidDocument(buffer, record.contentType)) {
      return sendError(res, 500, "Stored Academic Calendar file is invalid.");
    }

    const fileName = sanitizeFileName(record.originalFileName);

    res.set({
      "Content-Type": record.contentType,
      "Content-Length": String(buffer.length),
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "public, no-cache",
      "X-Content-Type-Options": "nosniff",
    });

    return res.status(200).end(buffer);
  } catch (error) {
    next(error);
  }
};