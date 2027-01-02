
import mongoose from "mongoose";
import WebsitePaymentDetail from "../models/WebsitePaymentDetail.js";

const MAX_QR_SIZE = 2 * 1024 * 1024;

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getInstituteId = (req) =>
  req.institute?.instituteId;

const detectQrMimeType = (buffer) => {
  if (!Buffer.isBuffer(buffer)) return null;

  // PNG signature
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    )
  ) {
    return "image/png";
  }

  // JPEG signature
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }

  return null;
};

const normalizePaymentPayload = (body) => {
  let paymentTypes = body.paymentTypes;

  if (typeof paymentTypes === "string") {
    try {
      paymentTypes = JSON.parse(paymentTypes);
    } catch {
      return {
        error: "Invalid payment types.",
      };
    }
  }

  if (
    !Array.isArray(paymentTypes) ||
    paymentTypes.length < 1 ||
    paymentTypes.length > 3 ||
    new Set(paymentTypes).size !== paymentTypes.length ||
    !paymentTypes.every((type) =>
      ["bank", "upi", "qr"].includes(type)
    )
  ) {
    return {
      error: "Select valid payment types.",
    };
  }

  const parseObjectField = (value) => {
    if (!value) return {};

    if (typeof value === "object" && !Array.isArray(value)) {
      return value;
    }

    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);

        return parsed &&
          typeof parsed === "object" &&
          !Array.isArray(parsed)
          ? parsed
          : {};
      } catch {
        return {};
      }
    }

    return {};
  };

  const normalized = {
    paymentTypes,
    isActive:
      body.isActive === true ||
      body.isActive === "true",
    bankDetails: {},
    upiDetails: {},
  };

  if (paymentTypes.includes("bank")) {
    const bank = parseObjectField(body.bankDetails);

    const fields = {
      accountHolderName: bank.accountHolderName,
      bankName: bank.bankName,
      accountNumber: bank.accountNumber,
      ifscCode: bank.ifscCode,
      branchName: bank.branchName,
    };

    for (const [field, value] of Object.entries(fields)) {
      const text = String(value || "").trim();

      if (!text) {
        return {
          error: `${field} is required.`,
        };
      }

      normalized.bankDetails[field] = text;
    }

    normalized.bankDetails.ifscCode =
      normalized.bankDetails.ifscCode.toUpperCase();

    if (
      !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(
        normalized.bankDetails.ifscCode
      )
    ) {
      return {
        error: "Enter a valid Indian IFSC code.",
      };
    }

    if (
      !/^[0-9]{6,34}$/.test(
        normalized.bankDetails.accountNumber
      )
    ) {
      return {
        error: "Enter a valid bank account number.",
      };
    }
  }

  if (paymentTypes.includes("upi")) {
    const upi = parseObjectField(body.upiDetails);
    const upiId = String(upi.upiId || "")
      .trim()
      .toLowerCase();

    if (
      !upiId ||
      !/^[a-z0-9._-]{2,100}@[a-z0-9.-]{2,64}$/i.test(upiId)
    ) {
      return {
        error: "Enter a valid UPI ID.",
      };
    }

    normalized.upiDetails.upiId = upiId;
  }

  return {
    data: normalized,
  };
};

const toSafeAdminRecord = (record) => {
  const item = record.toObject
    ? record.toObject()
    : record;

  delete item.qrCodeData;

  return {
    ...item,
    hasQrCode: Boolean(
      item.qrCodeContentType && item.qrCodeSize
    ),
    qrCodeUrl: item.paymentTypes?.includes("qr")
      ? `/api/website-editor/payment-details/${item._id}/qr-code`
      : "",
  };
};

const toSafePublicRecord = (record) => ({
  _id: record._id,
  paymentTypes: record.paymentTypes,
  bankDetails: record.paymentTypes.includes("bank")
    ? record.bankDetails
    : undefined,
  upiDetails: record.paymentTypes.includes("upi")
    ? record.upiDetails
    : undefined,
  qrCodeUrl: record.paymentTypes.includes("qr") &&
    record.qrCodeContentType
      ? `/api/website-editor/public/payment-details/${record._id}/qr-code`
      : "",
  isActive: true,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const validateQrFile = (file) => {
  if (!file?.buffer) return null;

  if (file.size > MAX_QR_SIZE) {
    return "QR code image must be 2 MB or smaller.";
  }

  const detected = detectQrMimeType(file.buffer);

  if (!detected || detected !== file.mimetype) {
    return "The selected file is not a valid PNG or JPEG image.";
  }

  return null;
};

// ADMIN: List payment details
export const getWebsitePaymentDetails = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    const records = await WebsitePaymentDetail.find({
      instituteId,
    })
      .select("-qrCodeData")
      .sort({ createdAt: -1 })
      .lean();

    const data = records.map((record) => ({
      ...record,
      hasQrCode: Boolean(
        record.qrCodeContentType && record.qrCodeSize
      ),
      qrCodeUrl: record.paymentTypes?.includes("qr")
        ? `/api/website-editor/payment-details/${record._id}/qr-code`
        : "",
    }));

    return res.status(200).json({
      success: true,
      data: { paymentDetails: data },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Create payment detail
export const createWebsitePaymentDetail = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    const normalized = normalizePaymentPayload(req.body);

    if (normalized.error) {
      return sendError(res, 400, normalized.error);
    }

    const { data } = normalized;

    if (data.paymentTypes.includes("qr")) {
      const fileError = validateQrFile(req.file);

      if (fileError) {
        return sendError(res, 400, fileError);
      }

      if (!req.file) {
        return sendError(
          res,
          400,
          "QR code image is required."
        );
      }

      data.qrCodeData = req.file.buffer;
      data.qrCodeContentType = req.file.mimetype;
      data.qrCodeSize = req.file.size;
    }

    const record = await WebsitePaymentDetail.create({
      ...data,
      instituteId,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Payment details added successfully.",
      data: {
        paymentDetail: toSafeAdminRecord(record),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Update payment detail
export const updateWebsitePaymentDetail = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);
    const { id } = req.params;

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    if (!mongoose.isValidObjectId(id)) {
      return sendError(res, 400, "Invalid payment detail ID.");
    }

    const record = await WebsitePaymentDetail.findOne({
      _id: id,
      instituteId,
    }).select("+qrCodeData");

    if (!record) {
      return sendError(res, 404, "Payment detail not found.");
    }

    const normalized = normalizePaymentPayload(req.body);

    if (normalized.error) {
      return sendError(res, 400, normalized.error);
    }

    const { data } = normalized;

    record.paymentTypes = data.paymentTypes;
    record.bankDetails = data.bankDetails;
    record.upiDetails = data.upiDetails;
    record.isActive = data.isActive;
    record.updatedBy = req.user._id;

    if (data.paymentTypes.includes("qr")) {
      if (req.file) {
        const fileError = validateQrFile(req.file);

        if (fileError) {
          return sendError(res, 400, fileError);
        }

        record.qrCodeData = req.file.buffer;
        record.qrCodeContentType = req.file.mimetype;
        record.qrCodeSize = req.file.size;
      } else if (
        !record.qrCodeData ||
        !record.qrCodeContentType
      ) {
        return sendError(
          res,
          400,
          "QR code image is required."
        );
      }
    } else {
      record.qrCodeData = undefined;
      record.qrCodeContentType = undefined;
      record.qrCodeSize = undefined;
    }

    await record.save();

    return res.status(200).json({
      success: true,
      message: "Payment details updated successfully.",
      data: {
        paymentDetail: toSafeAdminRecord(record),
      },
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: Delete payment detail
export const deleteWebsitePaymentDetail = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);
    const { id } = req.params;

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    if (!mongoose.isValidObjectId(id)) {
      return sendError(res, 400, "Invalid payment detail ID.");
    }

    const deleted = await WebsitePaymentDetail.findOneAndDelete({
      _id: id,
      instituteId,
    });

    if (!deleted) {
      return sendError(res, 404, "Payment detail not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Payment details deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// PUBLIC: Active payment details only
export const getPublicWebsitePaymentDetails = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);

    if (!instituteId) {
      return sendError(res, 403, "Institute context is required.");
    }

    const records = await WebsitePaymentDetail.find({
      instituteId,
      isActive: true,
    })
      .select(
        "paymentTypes bankDetails upiDetails qrCodeContentType createdAt updatedAt"
      )
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        paymentDetails: records.map(toSafePublicRecord),
      },
    });
  } catch (error) {
    next(error);
  }
};

// QR image delivery
export const getWebsitePaymentQrCode = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req);
    const { id } = req.params;

    if (!instituteId) {
      return sendError(
        res,
        403,
        "Institute context is required."
      );
    }

    if (!mongoose.isValidObjectId(id)) {
      return sendError(
        res,
        400,
        "Invalid payment detail ID."
      );
    }

    // Identify public requests using the complete mounted route.
    const requestPath = `${req.baseUrl || ""}${req.path || ""}`;
    const isPublic = requestPath.includes("/public/");

    const query = {
      _id: id,
      instituteId,
      paymentTypes: "qr",
    };

    if (isPublic) {
      query.isActive = true;
    }

    // IMPORTANT:
    // Do not use lean() here. Keep Mongoose Buffer casting
    // for reliable retrieval of the stored binary image.
    const record = await WebsitePaymentDetail.findOne(query)
      .select("+qrCodeData qrCodeContentType qrCodeSize");

    if (
      !record ||
      !record.qrCodeData ||
      !record.qrCodeContentType
    ) {
      return sendError(
        res,
        404,
        "QR code image not found."
      );
    }

    if (
      !["image/png", "image/jpeg"].includes(
        record.qrCodeContentType
      )
    ) {
      return sendError(
        res,
        415,
        "Unsupported QR image format."
      );
    }

    const buffer = Buffer.from(record.qrCodeData);

    if (!buffer.length) {
      return sendError(
        res,
        404,
        "QR code image is empty."
      );
    }

    const detectedMimeType = detectQrMimeType(buffer);

    if (detectedMimeType !== record.qrCodeContentType) {
      return sendError(
        res,
        500,
        "Stored QR image is invalid."
      );
    }

    res.set({
      "Content-Type": detectedMimeType,
      "Content-Length": String(buffer.length),
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });

    return res.status(200).end(buffer);
  } catch (error) {
    next(error);
  }
};
