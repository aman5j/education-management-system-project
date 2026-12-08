
import mongoose from "mongoose";
import Certificate from "../models/Certificate.js";

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

export const failCertificateGeneration = async (req, res, next) => {
  try {
    const { id } = req.params;
    const instituteId = req.institute?.instituteId;
    const reservationToken = String(
      req.get("x-certificate-reservation-token") || ""
    ).trim();

    if (!mongoose.isValidObjectId(id)) {
      return fail(res, 400, "Invalid certificate ID.");
    }

    if (!mongoose.isValidObjectId(instituteId)) {
      return fail(res, 400, "Institute context is missing or invalid.");
    }

    if (!reservationToken) {
      return fail(res, 400, "Certificate reservation token is missing.");
    }

    const message = String(
      req.body?.message || "Certificate PDF generation failed."
    )
      .replace(/[<>]/g, "")
      .slice(0, 1000);

    const updated = await Certificate.findOneAndUpdate(
      {
        _id: id,
        instituteId,
        generationState: "Generating",
        generationToken: reservationToken,
        status: { $ne: "Revoked" },
      },
      {
        $set: {
          generationState: "Failed",
          generationError: message,
          certificateUrl: "",
        },
        $unset: {
          generationToken: 1,
        },
        $push: {
          auditHistory: {
            action: "GENERATION_FAILED",
            performedBy: req.user?._id || req.user?.id || null,
            performedAt: new Date(),
            remarks: message.slice(0, 500),
          },
        },
      },
      {
        new: true,
        runValidators: true,
      }
    ).select("_id certificateNo generationState generationError");

    if (updated) {
      return res.status(200).json({
        success: true,
        message: "Failed generation reservation released. You can retry.",
        data: updated,
      });
    }

    // A timeout can occur after the server successfully finalized the PDF.
    // Do not turn a successfully generated certificate into Failed.
    const current = await Certificate.findOne({
      _id: id,
      instituteId,
    })
      .select("_id generationState")
      .lean();

    if (current?.generationState === "Generated") {
      return res.status(200).json({
        success: true,
        message: "The certificate was already finalized successfully.",
        data: {
          id: String(current._id),
          generationState: "Generated",
        },
      });
    }

    return fail(
      res,
      409,
      "The reservation has changed or is no longer owned by this request."
    );
  } catch (error) {
    next(error);
  }
};
