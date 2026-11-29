
import mongoose from "mongoose";

const sendError = (res, status, message, errorCode) =>
  res.status(status).json({
    success: false,
    message,
    ...(errorCode ? { errorCode } : {}),
  });

const getModel = (req, name) => {
  if (typeof req.getTenantModel !== "function") {
    throw new Error("TENANT_MODEL_ACCESSOR_UNAVAILABLE");
  }

  return req.getTenantModel(name);
};

const isValidId = (value) =>
  mongoose.isValidObjectId(value);

const normalizeEmail = (value) =>
  typeof value === "string"
    ? value.trim().toLowerCase()
    : "";

const escapeRegex = (value = "") =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseBoolean = (value, fallback = true) => {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  return value === true || value === "true";
};

const STUDENT_STATUSES = ["active", "inactive"];

const SORT_FIELDS = [
  "createdAt",
  "firstName",
  "surname",
  "rollNo",
  "mobile",
  "status",
];

/*
 * GET /api/tenant/students/attendance-roster
 *
 * Uses only current institute models.
 */
export const getTenantAttendanceRoster = async (
  req,
  res,
  next
) => {
  try {
    const Student = getModel(req, "Student");
    const StudentAdmission = getModel(req, "StudentAdmission");
    const Batch = getModel(req, "Batch");

    const { course_id, batch_id } = req.query;

    if (
      !isValidId(course_id) ||
      !isValidId(batch_id)
    ) {
      return sendError(
        res,
        400,
        "Valid course_id and batch_id are required.",
        "INVALID_COURSE_OR_BATCH_ID"
      );
    }

    const batch = await Batch.findOne({
      _id: batch_id,
      course_id,
    })
      .select("_id")
      .lean();

    if (!batch) {
      return sendError(
        res,
        400,
        "Selected batch does not belong to the selected course.",
        "BATCH_COURSE_MISMATCH"
      );
    }

    const studentIds = await StudentAdmission.distinct(
      "student_id",
      {
        course_id,
        batch_id,
        status: "Active",
      }
    );

    const students = await Student.find({
      _id: { $in: studentIds },
      status: "active",
    })
      .select("_id rollNo firstName surname status")
      .sort({
        firstName: 1,
        surname: 1,
        rollNo: 1,
      })
      .lean();

    return res.status(200).json({
      success: true,
      data: { students },
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * GET /api/tenant/students
 */
export const getTenantStudents = async (
  req,
  res,
  next
) => {
  try {
    const Student = getModel(req, "Student");
    const StudentAdmission = getModel(
      req,
      "StudentAdmission"
    );
    const Batch = getModel(req, "Batch");

    const {
      search = "",
      status = "",
      course_id = "",
      batch_id = "",
      page = 1,
      limit = 10,
      sortBy = "createdAt",
      sortOrder = "desc",
    } = req.query;

    const pageNumber = Math.max(
      Number(page) || 1,
      1
    );

    const limitNumber = Math.min(
      Math.max(Number(limit) || 10, 1),
      100
    );

    const skip = (pageNumber - 1) * limitNumber;

    const filter = {};

    if (status) {
      if (!STUDENT_STATUSES.includes(status)) {
        return sendError(
          res,
          400,
          "Invalid student status.",
          "INVALID_STUDENT_STATUS"
        );
      }

      filter.status = status;
    }

    if (course_id && !isValidId(course_id)) {
      return sendError(
        res,
        400,
        "Invalid course ID.",
        "INVALID_COURSE_ID"
      );
    }

    if (batch_id && !isValidId(batch_id)) {
      return sendError(
        res,
        400,
        "Invalid batch ID.",
        "INVALID_BATCH_ID"
      );
    }

    if (course_id || batch_id) {
      const admissionFilter = {};

      if (course_id) {
        admissionFilter.course_id = course_id;
      }

      if (batch_id) {
        admissionFilter.batch_id = batch_id;
      }

      if (course_id && batch_id) {
        const batch = await Batch.findOne({
          _id: batch_id,
          course_id,
        })
          .select("_id")
          .lean();

        if (!batch) {
          return sendError(
            res,
            400,
            "Selected batch does not belong to the selected course.",
            "BATCH_COURSE_MISMATCH"
          );
        }
      }

      const studentIds = await StudentAdmission.distinct(
        "student_id",
        admissionFilter
      );

      filter._id = { $in: studentIds };
    }

    const normalizedSearch = String(search).trim();

    if (normalizedSearch) {
      const searchRegex = new RegExp(
        escapeRegex(normalizedSearch),
        "i"
      );

      filter.$or = [
        { firstName: searchRegex },
        { surname: searchRegex },
        { fatherName: searchRegex },
        { mobile: searchRegex },
        { email: searchRegex },
        { rollNo: searchRegex },
      ];
    }

    const safeSortBy = SORT_FIELDS.includes(sortBy)
      ? sortBy
      : "createdAt";

    const safeSortOrder =
      sortOrder === "asc" ? 1 : -1;

    const [students, total] = await Promise.all([
      Student.find(filter)
        .sort({ [safeSortBy]: safeSortOrder })
        .skip(skip)
        .limit(limitNumber)
        .lean(),

      Student.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        students,
        pagination: {
          page: pageNumber,
          limit: limitNumber,
          total,
          totalPages: Math.ceil(total / limitNumber),
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * GET /api/tenant/students/:id
 */
export const getTenantStudent = async (
  req,
  res,
  next
) => {
  try {
    const Student = getModel(req, "Student");
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid student ID.",
        "INVALID_STUDENT_ID"
      );
    }

    const student = await Student.findById(id).lean();

    if (!student) {
      return sendError(
        res,
        404,
        "Student not found.",
        "STUDENT_NOT_FOUND"
      );
    }

    return res.status(200).json({
      success: true,
      data: student,
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * POST /api/tenant/students
 *
 * Profile image and signature uploads will be added
 * in Batch 4C using tenant-private file storage.
 */
export const createTenantStudent = async (
  req,
  res,
  next
) => {
  try {
    const Student = getModel(req, "Student");

    const {
      rollNo,
      firstName,
      surname,
      fatherName,
      motherName,
      relationship,
      dob,
      gender,
      mobile,
      alternateMobile,
      email,
      address,
      pincode,
      showFatherName,
      showSurname,
      status,
    } = req.body;

    const normalizedRollNo =
      typeof rollNo === "string"
        ? rollNo.trim()
        : "";

    const normalizedFirstName =
      typeof firstName === "string"
        ? firstName.trim()
        : "";

    const normalizedMobile =
      typeof mobile === "string"
        ? mobile.trim()
        : "";

    const normalizedEmail = normalizeEmail(email);

    if (!normalizedRollNo) {
      return sendError(
        res,
        400,
        "Roll number is required.",
        "ROLL_NUMBER_REQUIRED"
      );
    }

    if (normalizedFirstName.length < 2) {
      return sendError(
        res,
        400,
        "First name must contain at least 2 characters.",
        "INVALID_FIRST_NAME"
      );
    }

    if (!normalizedMobile) {
      return sendError(
        res,
        400,
        "Mobile number is required.",
        "MOBILE_REQUIRED"
      );
    }

    if (!normalizedEmail) {
      return sendError(
        res,
        400,
        "Student email is required.",
        "EMAIL_REQUIRED"
      );
    }

    if (
      status !== undefined &&
      !STUDENT_STATUSES.includes(status)
    ) {
      return sendError(
        res,
        400,
        "Invalid student status. Use active or inactive.",
        "INVALID_STUDENT_STATUS"
      );
    }

    const [existingRollNo, existingEmail] =
      await Promise.all([
        Student.exists({ rollNo: normalizedRollNo }),
        Student.exists({ email: normalizedEmail }),
      ]);

    if (existingRollNo) {
      return sendError(
        res,
        409,
        "This roll number is already assigned to another student.",
        "DUPLICATE_ROLL_NUMBER"
      );
    }

    if (existingEmail) {
      return sendError(
        res,
        409,
        "This email is already assigned to another student.",
        "DUPLICATE_STUDENT_EMAIL"
      );
    }

    const student = await Student.create({
      rollNo: normalizedRollNo,
      firstName: normalizedFirstName,
      surname: surname?.trim?.() || "",
      fatherName: fatherName?.trim?.() || "",
      motherName: motherName?.trim?.() || "",
      relationship: relationship?.trim?.() || "Father",
      dob: dob || null,
      gender: gender || "",
      mobile: normalizedMobile,
      alternateMobile: alternateMobile?.trim?.() || "",
      email: normalizedEmail,
      address: address?.trim?.() || "",
      pincode: pincode?.trim?.() || "",
      profileImage: "",
      signature: "",
      showFatherName: parseBoolean(showFatherName),
      showSurname: parseBoolean(showSurname),
      status: status || "active",
    });

    return res.status(201).json({
      success: true,
      message: "Student created successfully.",
      data: student,
    });
  } catch (error) {
    if (error?.code === 11000) {
      const duplicateField = Object.keys(
        error.keyPattern || {}
      )[0];

      if (duplicateField === "email") {
        return sendError(
          res,
          409,
          "This email is already assigned to another student.",
          "DUPLICATE_STUDENT_EMAIL"
        );
      }

      if (duplicateField === "rollNo") {
        return sendError(
          res,
          409,
          "This roll number is already assigned to another student.",
          "DUPLICATE_ROLL_NUMBER"
        );
      }
    }

    return next(error);
  }
};

/*
 * PUT /api/tenant/students/:id
 *
 * Roll number remains unchanged during editing,
 * matching the existing Student management behavior.
 */
export const updateTenantStudent = async (
  req,
  res,
  next
) => {
  try {
    const Student = getModel(req, "Student");
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid student ID.",
        "INVALID_STUDENT_ID"
      );
    }

    const student = await Student.findById(id);

    if (!student) {
      return sendError(
        res,
        404,
        "Student not found.",
        "STUDENT_NOT_FOUND"
      );
    }

    const {
      firstName,
      surname,
      fatherName,
      motherName,
      relationship,
      dob,
      gender,
      mobile,
      alternateMobile,
      email,
      address,
      pincode,
      status,
      showFatherName,
      showSurname,
    } = req.body;

    if (
      status !== undefined &&
      !STUDENT_STATUSES.includes(status)
    ) {
      return sendError(
        res,
        400,
        "Invalid student status. Use active or inactive.",
        "INVALID_STUDENT_STATUS"
      );
    }

    if (firstName !== undefined) {
      if (
        typeof firstName !== "string" ||
        firstName.trim().length < 2
      ) {
        return sendError(
          res,
          400,
          "First name must contain at least 2 characters.",
          "INVALID_FIRST_NAME"
        );
      }

      student.firstName = firstName.trim();
    }

    const stringFields = [
      "surname",
      "fatherName",
      "motherName",
      "relationship",
      "mobile",
      "alternateMobile",
      "address",
      "pincode",
    ];

    for (const field of stringFields) {
      if (req.body[field] !== undefined) {
        if (typeof req.body[field] !== "string") {
          return sendError(
            res,
            400,
            `Invalid ${field}.`,
            "INVALID_STUDENT_FIELD"
          );
        }

        student[field] = req.body[field].trim();
      }
    }

    if (dob !== undefined) {
      student.dob = dob || null;
    }

    if (gender !== undefined) {
      student.gender = gender;
    }

    if (email !== undefined) {
      const normalizedEmail = normalizeEmail(email);

      if (!normalizedEmail) {
        return sendError(
          res,
          400,
          "Student email is required.",
          "EMAIL_REQUIRED"
        );
      }

      const duplicateEmail = await Student.exists({
        email: normalizedEmail,
        _id: { $ne: student._id },
      });

      if (duplicateEmail) {
        return sendError(
          res,
          409,
          "This email is already assigned to another student.",
          "DUPLICATE_STUDENT_EMAIL"
        );
      }

      student.email = normalizedEmail;
    }

    if (status !== undefined) {
      student.status = status;
    }

    if (showFatherName !== undefined) {
      student.showFatherName =
        parseBoolean(showFatherName, false);
    }

    if (showSurname !== undefined) {
      student.showSurname =
        parseBoolean(showSurname, false);
    }

    await student.save();

    return res.status(200).json({
      success: true,
      message: "Student updated successfully.",
      data: student,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return sendError(
        res,
        409,
        "A student with this unique value already exists.",
        "DUPLICATE_STUDENT_VALUE"
      );
    }

    return next(error);
  }
};

/*
 * PATCH /api/tenant/students/:id/status
 */
export const updateTenantStudentStatus = async (
  req,
  res,
  next
) => {
  try {
    const Student = getModel(req, "Student");
    const { id } = req.params;
    const { status } = req.body;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid student ID.",
        "INVALID_STUDENT_ID"
      );
    }

    if (!STUDENT_STATUSES.includes(status)) {
      return sendError(
        res,
        400,
        "Invalid student status.",
        "INVALID_STUDENT_STATUS"
      );
    }

    const student = await Student.findByIdAndUpdate(
      id,
      { status },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!student) {
      return sendError(
        res,
        404,
        "Student not found.",
        "STUDENT_NOT_FOUND"
      );
    }

    return res.status(200).json({
      success: true,
      message: "Student status updated successfully.",
      data: student,
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * DELETE /api/tenant/students/:id
 *
 * Preserve the existing linked-record protection.
 */
export const deleteTenantStudent = async (
  req,
  res,
  next
) => {
  try {
    const Student = getModel(req, "Student");

    const dependencyModelNames = [
      "StudentAdmission",
      "Payment",
      "Attendance",
      "User",
      "ExamResult",
      "HallTicket",
      "PracticeAttempt",
      "AssignmentSubmission",
      "AssignmentEvaluation",
      "Certificate",
      "LeaveRequest",
      "SupportTicket",
      "ExamAccessRequest",
    ];

    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid student ID.",
        "INVALID_STUDENT_ID"
      );
    }

    const student = await Student.findById(id);

    if (!student) {
      return sendError(
        res,
        404,
        "Student not found.",
        "STUDENT_NOT_FOUND"
      );
    }

    const dependencyChecks = await Promise.all(
      dependencyModelNames.map((modelName) => {
        const Model = getModel(req, modelName);

        const filter =
          modelName === "User"
            ? { studentRecord: student._id }
            : { student_id: student._id };

        return Model.exists(filter);
      })
    );

    if (dependencyChecks.some(Boolean)) {
      return sendError(
        res,
        409,
        "This student has linked academic, financial, attendance, examination, certificate, support, or login records. Deactivate the student instead of deleting the record.",
        "STUDENT_HAS_LINKED_RECORDS"
      );
    }

    await student.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Student deleted successfully.",
    });
  } catch (error) {
    return next(error);
  }
};
