
import mongoose from "mongoose";
import Course from "../models/Course.js";
import CourseEnquiry from "../models/CourseEnquiry.js";

// ==========================================
// RESPONSE HELPERS
// ==========================================

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ==========================================
// TRUSTED INSTITUTE CONTEXT
// ==========================================

const getInstituteId = (req, res) => {
  const instituteId = req.institute?.instituteId;

  if (
    !instituteId ||
    !mongoose.Types.ObjectId.isValid(instituteId)
  ) {
    fail(res, 400, "Institute context is required.");
    return null;
  }

  return instituteId;
};

// ==========================================
// PUBLIC: SUBMIT ENQUIRY
// POST /api/course-enquiries
// ==========================================

export const createCourseEnquiry = async (req, res, next) => {
  try {
    // Institute is resolved from the registered request domain.
    // Never accept instituteId from the public request body.
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const {
      fullName,
      email,
      phone = "",
      preparingFor = "",
      message,
    } = req.body || {};

    const cleanName = String(fullName || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanPhone = String(phone || "").trim();
    const cleanPreparingFor = String(preparingFor || "").trim();
    const cleanMessage = String(message || "").trim();

    if (cleanName.length < 2 || cleanName.length > 100) {
      return fail(res, 400, "Enter a valid full name.");
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (
      !emailRegex.test(cleanEmail) ||
      cleanEmail.length > 254
    ) {
      return fail(res, 400, "Enter a valid email address.");
    }

    if (
      cleanPhone &&
      !/^[0-9+\-\s()]{7,20}$/.test(cleanPhone)
    ) {
      return fail(res, 400, "Enter a valid phone number.");
    }

    if (cleanPreparingFor.length > 150) {
      return fail(res, 400, "Preparing for value is too long.");
    }

    if (
      cleanMessage.length < 5 ||
      cleanMessage.length > 2000
    ) {
      return fail(
        res,
        400,
        "Message must contain between 5 and 2000 characters."
      );
    }

    let course = null;
    let enquiryType = "General";
    let courseTitle = "";

    if (
      cleanPreparingFor &&
      cleanPreparingFor !== "General Enquiry"
    ) {
      if (!mongoose.Types.ObjectId.isValid(cleanPreparingFor)) {
        return fail(res, 400, "Invalid course selection.");
      }

      // A public enquiry can select only a published course
      // belonging to the institute resolved from the domain.
      course = await Course.findOne({
        _id: cleanPreparingFor,
        instituteId,
        status: "Published",
      }).select("_id courseTitle");

      if (!course) {
        return fail(
          res,
          400,
          "The selected course is no longer available."
        );
      }

      enquiryType = "Course";
      courseTitle = course.courseTitle;
    }

    const enquiry = await CourseEnquiry.create({
      instituteId,
      fullName: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      preparingFor:
        cleanPreparingFor === "General Enquiry"
          ? "General Enquiry"
          : courseTitle,
      enquiryType,
      course: course?._id || null,
      courseTitle,
      message: cleanMessage,
    });

    return res.status(201).json({
      success: true,
      message: "Your enquiry has been submitted successfully.",
      data: {
        enquiryId: enquiry._id,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// ADMIN: LIST ENQUIRIES
// GET /api/course-enquiries
// ==========================================

export const getCourseEnquiries = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number(req.query.limit) || 10)
    );

    const search = String(req.query.search || "").trim();
    const status = String(req.query.status || "").trim();

    // All list queries must begin with institute ownership.
    const filter = { instituteId };

    if (status) {
      if (!["New", "Contacted", "Closed"].includes(status)) {
        return fail(res, 400, "Invalid enquiry status.");
      }

      filter.status = status;
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");

      filter.$or = [
        { fullName: regex },
        { email: regex },
        { phone: regex },
        { courseTitle: regex },
        { message: regex },
      ];
    }

    const [enquiries, total, statusCounts] = await Promise.all([
      CourseEnquiry.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      CourseEnquiry.countDocuments(filter),

      // Statistics are also restricted to this institute.
      CourseEnquiry.aggregate([
        {
          $match: {
            instituteId: new mongoose.Types.ObjectId(
              String(instituteId)
            ),
          },
        },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const counts = {
      New: 0,
      Contacted: 0,
      Closed: 0,
    };

    statusCounts.forEach((item) => {
      if (Object.prototype.hasOwnProperty.call(counts, item._id)) {
        counts[item._id] = item.count;
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        enquiries,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
        counts,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// ADMIN: GET SINGLE ENQUIRY
// GET /api/course-enquiries/:id
// ==========================================

export const getCourseEnquiryById = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return fail(res, 400, "Invalid enquiry ID.");
    }

    // ID alone is not sufficient. Ownership must also match.
    const enquiry = await CourseEnquiry.findOne({
      _id: req.params.id,
      instituteId,
    }).lean();

    if (!enquiry) {
      return fail(res, 404, "Enquiry not found.");
    }

    return res.status(200).json({
      success: true,
      data: { enquiry },
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// ADMIN: UPDATE ENQUIRY STATUS
// PATCH /api/course-enquiries/:id/status
// ==========================================

export const updateCourseEnquiryStatus = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const { status } = req.body || {};

    if (!["New", "Contacted", "Closed"].includes(status)) {
      return fail(res, 400, "Invalid enquiry status.");
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return fail(res, 400, "Invalid enquiry ID.");
    }

    const enquiry = await CourseEnquiry.findOneAndUpdate(
      {
        _id: req.params.id,
        instituteId,
      },
      {
        $set: { status },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!enquiry) {
      return fail(res, 404, "Enquiry not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Enquiry status updated successfully.",
      data: { enquiry },
    });
  } catch (error) {
    next(error);
  }
};

// ==========================================
// ADMIN: DELETE ENQUIRY
// DELETE /api/course-enquiries/:id
// ==========================================

export const deleteCourseEnquiry = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return fail(res, 400, "Invalid enquiry ID.");
    }

    const enquiry = await CourseEnquiry.findOneAndDelete({
      _id: req.params.id,
      instituteId,
    });

    if (!enquiry) {
      return fail(res, 404, "Enquiry not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Enquiry permanently deleted.",
    });
  } catch (error) {
    next(error);
  }
};
