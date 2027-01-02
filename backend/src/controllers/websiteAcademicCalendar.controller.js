
import WebsiteAcademicCalendar from "../models/WebsiteAcademicCalendar.js";

const MAX_PDF_SIZE = 10 * 1024 * 1024;

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getInstituteId = (req) =>
  req.institute?.instituteId;

const sanitizeFileName = (value) => {
  const name = String(value || "academic-calendar.pdf")
    .split(/[\\/]/)
    .pop()
    .replace(/[\r\n]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 170);

  if (!name || !name.toLowerCase().endsWith(".pdf")) {
    return "academic-calendar.pdf";
  }

  return name;
};

const isValidPdf = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 100) {
    return false;
  }

  const header = buffer.subarray(0, 8).toString("ascii");

  const tail = buffer
    .subarray(Math.max(0, buffer.length - 2048))
    .toString("latin1");

  return (
    header.startsWith("%PDF-") &&
    tail.includes("%%EOF")
  );
};

const toCalendarMetadata = (record) => {
  if (!record) {
    return {
      available: false,
      fileName: "",
      fileSizeBytes: 0,
      updatedAt: null,
      previewUrl: "",
      downloadUrl: "",
    };
  }

  return {
    available: true,
    fileName: record.originalFileName,
    fileSizeBytes: record.fileSizeBytes,
    updatedAt: record.updatedAt,
    previewUrl:
      "/api/website-editor/academic-calendar/pdf",
    downloadUrl:
      "/api/website-editor/public/academic-calendar/download",
  };
};

// ADMIN: Get uploaded calendar information.
export const getWebsiteAcademicCalendar = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(
        res,
        403,
        "Institute context is required."
      );
    }

    const record = await WebsiteAcademicCalendar.findOne({
      instituteId,
    })
      .select("-pdfData")
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        academicCalendar: toCalendarMetadata(record),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Upload or replace the academic calendar PDF.
export const uploadWebsiteAcademicCalendar = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(
        res,
        403,
        "Institute context is required."
      );
    }

    if (!req.file?.buffer) {
      return sendError(
        res,
        400,
        "Please select an academic calendar PDF."
      );
    }

    if (req.file.size > MAX_PDF_SIZE) {
      return sendError(
        res,
        413,
        "Academic Calendar PDF cannot exceed 10 MB."
      );
    }

    if (!isValidPdf(req.file.buffer)) {
      return sendError(
        res,
        400,
        "The uploaded file is not a valid PDF document."
      );
    }

    const fileName = sanitizeFileName(
      req.file.originalname
    );

    const record = await WebsiteAcademicCalendar.findOneAndUpdate(
      { instituteId },
      {
        $set: {
          pdfData: req.file.buffer,
          originalFileName: fileName,
          contentType: "application/pdf",
          fileSizeBytes: req.file.size,
          uploadedBy: req.user._id,
        },
        $setOnInsert: {
          instituteId,
        },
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
      data: {
        academicCalendar: toCalendarMetadata(record),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Delete the current academic calendar.
export const deleteWebsiteAcademicCalendar = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(
        res,
        403,
        "Institute context is required."
      );
    }

    const deleted = await WebsiteAcademicCalendar.findOneAndDelete({
      instituteId,
    });

    if (!deleted) {
      return sendError(
        res,
        404,
        "Academic Calendar was not found."
      );
    }

    return res.status(200).json({
      success: true,
      message: "Academic Calendar deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Preview the stored PDF.
export const getWebsiteAcademicCalendarPdf = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(
        res,
        403,
        "Institute context is required."
      );
    }

    const record = await WebsiteAcademicCalendar.findOne({
      instituteId,
    }).select("+pdfData");

    if (!record?.pdfData) {
      return sendError(
        res,
        404,
        "Academic Calendar PDF was not found."
      );
    }

    const buffer = Buffer.from(record.pdfData);

    if (!isValidPdf(buffer)) {
      return sendError(
        res,
        500,
        "Stored Academic Calendar PDF is invalid."
      );
    }

    res.set({
      "Content-Type": "application/pdf",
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

// PUBLIC: Return availability and safe metadata only.
export const getPublicWebsiteAcademicCalendar = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(
        res,
        403,
        "Institute context is required."
      );
    }

    const record = await WebsiteAcademicCalendar.findOne({
      instituteId,
    })
      .select("originalFileName fileSizeBytes updatedAt")
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        academicCalendar: toCalendarMetadata(record),
      },
    });
  } catch (error) {
    next(error);
  }
};

// PUBLIC: Download the current institute PDF.
export const downloadPublicWebsiteAcademicCalendar = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(
        res,
        403,
        "Institute context is required."
      );
    }

    const record = await WebsiteAcademicCalendar.findOne({
      instituteId,
    }).select("+pdfData");

    if (!record?.pdfData) {
      return sendError(
        res,
        404,
        "Academic Calendar is not available."
      );
    }

    const buffer = Buffer.from(record.pdfData);

    if (!isValidPdf(buffer)) {
      return sendError(
        res,
        500,
        "Stored Academic Calendar PDF is invalid."
      );
    }

    const fileName = sanitizeFileName(
      record.originalFileName
    );

    res.set({
      "Content-Type": "application/pdf",
      "Content-Length": String(buffer.length),
      "Content-Disposition":
        `attachment; filename="${fileName}"`,
      "Cache-Control": "public, no-cache",
      "X-Content-Type-Options": "nosniff",
    });

    return res.status(200).end(buffer);
  } catch (error) {
    next(error);
  }
};
