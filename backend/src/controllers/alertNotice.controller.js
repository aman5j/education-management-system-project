
import mongoose from "mongoose";

import AlertNotice from "../models/AlertNotice.js";
import AlertNoticeDismissal from "../models/AlertNoticeDismissal.js";
import {
  deleteAlertNoticeImage,
  uploadAlertNoticeImage,
} from "../services/alertNoticeStorage.service.js";

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const validateDates = (startAt, endAt) => {
  const start = new Date(startAt);

  if (!startAt || Number.isNaN(start.getTime())) {
    return "Please provide a valid notice start date.";
  }

  if (endAt) {
    const end = new Date(endAt);

    if (Number.isNaN(end.getTime())) {
      return "Please provide a valid notice expiry date.";
    }

    if (end <= start) {
      return "Expiry date must be later than the start date.";
    }
  }

  return null;
};

// ADMIN: GET ALL NOTICES
export const getAdminAlertNotices = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const notices = await AlertNotice.find({ instituteId })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    return res.json({
      success: true,
      data: notices,
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: CREATE NOTICE
export const createAlertNotice = async (req, res, next) => {
  let uploadedImage = null;

  try {
    const instituteId = req.institute?.instituteId;
    if (!instituteId) {
      return sendError(res, 403, "Institute context is missing.");
    }

    if (!req.file) {
      return sendError(res, 400, "Please upload a notice image.");
    }

    const title = String(req.body.title || "").trim();
    const startAt = req.body.startAt || new Date();
    const endAt = req.body.endAt || null;

    if (!title || title.length > 150) {
      return sendError(
        res,
        400,
        "Notice title is required (maximum 150 characters)."
      );
    }

    const dateError = validateDates(startAt, endAt);

    if (dateError) {
      return sendError(res, 400, dateError);
    }

    uploadedImage = await uploadAlertNoticeImage({
      buffer: req.file.buffer,
      mimetype: req.file.mimetype,
      instituteId,
    });

    const notice = await AlertNotice.create({
      instituteId,
      title,
      image: uploadedImage.secureUrl,
      imagePublicId: uploadedImage.publicId,
      imageStorageProvider: uploadedImage.storageProvider,
      startAt: new Date(startAt),
      endAt: endAt ? new Date(endAt) : null,
      status: req.body.status === "Inactive" ? "Inactive" : "Active",
      audience: "all",
      createdBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Alert notice created successfully.",
      data: notice,
    });
  } catch (error) {
    if (uploadedImage?.publicId) {
      await deleteAlertNoticeImage({
        imagePublicId: uploadedImage.publicId,
      });
    }

    if (error?.statusCode) {
      return sendError(res, error.statusCode, error.message);
    }

    next(error);
  }
};

// ADMIN: UPDATE NOTICE
export const updateAlertNotice = async (req, res, next) => {
  let uploadedImage = null;

  try {
    const instituteId = req.institute?.instituteId;
    if (!instituteId) {
      return sendError(res, 403, "Institute context is missing.");
    }

    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return sendError(res, 400, "Invalid notice ID.");
    }

    const notice = await AlertNotice.findOne({ _id: id, instituteId });

    if (!notice) {
      return sendError(res, 404, "Notice not found.");
    }

    const title = String(req.body.title || "").trim();
    const startAt = req.body.startAt || notice.startAt;
    const endAt =
      req.body.endAt === ""
        ? null
        : req.body.endAt ?? notice.endAt;

    if (!title || title.length > 150) {
      return sendError(res, 400, "Notice title is required.");
    }

    const dateError = validateDates(startAt, endAt);

    if (dateError) {
      return sendError(res, 400, dateError);
    }

    const oldImage = notice.image;
    const oldImagePublicId = notice.imagePublicId;

    if (req.file) {
      uploadedImage = await uploadAlertNoticeImage({
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        instituteId,
      });

      notice.image = uploadedImage.secureUrl;
      notice.imagePublicId = uploadedImage.publicId;
      notice.imageStorageProvider = uploadedImage.storageProvider;
    }

    notice.title = title;
    notice.startAt = new Date(startAt);
    notice.endAt = endAt ? new Date(endAt) : null;
    notice.status = req.body.status === "Inactive" ? "Inactive" : "Active";
    notice.updatedBy = req.user._id;

    await notice.save();

    if (uploadedImage) {
      const shouldDeleteOld =
        (oldImagePublicId && oldImagePublicId !== uploadedImage.publicId) ||
        (!oldImagePublicId && oldImage && oldImage !== uploadedImage.secureUrl);

      if (shouldDeleteOld) {
        await deleteAlertNoticeImage({
          image: oldImage,
          imagePublicId: oldImagePublicId,
        });
      }
    }

    return res.json({
      success: true,
      message: "Alert notice updated successfully.",
      data: notice,
    });
  } catch (error) {
    if (uploadedImage?.publicId) {
      await deleteAlertNoticeImage({
        imagePublicId: uploadedImage.publicId,
      });
    }

    if (error?.statusCode) {
      return sendError(res, error.statusCode, error.message);
    }

    next(error);
  }
};

// ADMIN: CHANGE STATUS
export const updateAlertNoticeStatus = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return sendError(res, 400, "Invalid notice ID.");
    }

    const status = req.body.status;

    if (!["Active", "Inactive"].includes(status)) {
      return sendError(res, 400, "Invalid notice status.");
    }

    const notice = await AlertNotice.findOneAndUpdate(
      { _id: id, instituteId },
      {
        status,
        updatedBy: req.user._id,
      },
      { new: true, runValidators: true }
    );

    if (!notice) {
      return sendError(res, 404, "Notice not found.");
    }

    return res.json({
      success: true,
      message: `Notice ${status.toLowerCase()} successfully.`,
      data: notice,
    });
  } catch (error) {
    next(error);
  }
};

// ADMIN: DELETE NOTICE
export const deleteAlertNotice = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return sendError(res, 400, "Invalid notice ID.");
    }

    const notice = await AlertNotice.findOneAndDelete({ _id: id, instituteId });

    if (!notice) {
      return sendError(res, 404, "Notice not found.");
    }

    await Promise.all([
      deleteAlertNoticeImage({
        image: notice.image,
        imagePublicId: notice.imagePublicId,
      }),
      AlertNoticeDismissal.deleteMany({ notice: id, instituteId }),
    ]);

    return res.json({
      success: true,
      message: "Alert notice deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

// STUDENT: GET ACTIVE, NOT-YET-DISMISSED NOTICES
// export const getStudentAlertNotices = async (req, res, next) => {
//   try {
//     const now = new Date();

//     const dismissed = await AlertNoticeDismissal.find({
//       studentUser: req.user._id,
//     }).select("notice").lean();

//     const dismissedIds = dismissed.map((item) => item.notice);

//     const notices = await AlertNotice.find({
//       status: "Active",
//       audience: "all",
//       startAt: { $lte: now },
//       $and: [
//         {
//           $or: [
//             { endAt: null },
//             { endAt: { $gte: now } },
//           ],
//         },
//         {
//           _id: { $nin: dismissedIds },
//         },
//       ],
//     })
//       .sort({ createdAt: -1 })
//       .limit(10)
//       .select("title image startAt endAt createdAt")
//       .lean();

//     return res.json({
//       success: true,
//       data: notices,
//     });
//   } catch (error) {
//     next(error);
//   }
// };


// STUDENT: GET ALL CURRENTLY ACTIVE NOTICES
// Previously dismissed notices must also appear after refresh/login.
export const getStudentAlertNotices = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const now = new Date();

    const notices = await AlertNotice.find({
      instituteId,
      status: "Active",
      audience: "all",
      startAt: { $lte: now },
      $or: [
        { endAt: null },
        { endAt: { $gte: now } },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .select("title image startAt endAt createdAt")
      .lean();

    return res.json({
      success: true,
      data: notices,
    });
  } catch (error) {
    next(error);
  }
};


// STUDENT: DISMISS NOTICE
export const dismissStudentAlertNotice = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return sendError(res, 400, "Invalid notice ID.");
    }

    const notice = await AlertNotice.findOne({
      _id: id,
      status: "Active",
      instituteId,
    }).select("_id");

    if (!notice) {
      return sendError(res, 404, "Notice not found or inactive.");
    }

    await AlertNoticeDismissal.updateOne(
      {
        notice: id,
        studentUser: req.user._id,
        instituteId,
      },
      {
        $setOnInsert: {
          notice: id,
          studentUser: req.user._id,
          instituteId,
          dismissedAt: new Date(),
        },
      },
      { upsert: true }
    );

    return res.json({
      success: true,
      message: "Notice dismissed.",
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.json({
        success: true,
        message: "Notice already dismissed.",
      });
    }

    next(error);
  }
};
