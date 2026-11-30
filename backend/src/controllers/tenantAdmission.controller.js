
import mongoose from "mongoose";

const sendError = (res, status, message, code) =>
  res.status(status).json({
    success: false,
    message,
    ...(code ? { code } : {}),
  });

const getModel = (req, name) => {
  if (typeof req.getTenantModel !== "function") {
    throw new Error("TENANT_MODEL_ACCESSOR_UNAVAILABLE");
  }

  return req.getTenantModel(name);
};

const isValidId = (value) =>
  mongoose.isValidObjectId(value);

const escapeRegex = (value = "") =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizeDiscountType = (value) =>
  value === "Percentage" ? "Percentage" : "Amount";

/*
 * Preserve the legacy Admission fee calculation.
 * Do not change rounding or discount behavior here.
 */
export const calculateTenantAdmissionAmounts = ({
  courseFee,
  discountType,
  discountValue,
  isGstTaken,
  gstAmount,
  admissionFee,
}) => {
  const normalizedCourseFee = Math.max(
    Number(courseFee) || 0,
    0
  );

  const normalizedDiscountValue = Math.max(
    Number(discountValue) || 0,
    0
  );

  const normalizedDiscountType =
    normalizeDiscountType(discountType);

  let discountAmount = 0;

  if (normalizedDiscountType === "Percentage") {
    if (normalizedDiscountValue > 100) {
      throw new Error(
        "Percentage discount cannot exceed 100%."
      );
    }

    discountAmount =
      (normalizedCourseFee * normalizedDiscountValue) / 100;
  } else {
    discountAmount = normalizedDiscountValue;
  }

  discountAmount = Math.min(
    discountAmount,
    normalizedCourseFee
  );

  const taxableAmount =
    normalizedCourseFee - discountAmount;

  const normalizedGstAmount = isGstTaken
    ? Math.max(Number(gstAmount) || 0, 0)
    : 0;

  const normalizedAdmissionFee = Math.max(
    Number(admissionFee) || 0,
    0
  );

  const calculatedFinalAmount =
    taxableAmount +
    normalizedGstAmount +
    normalizedAdmissionFee;

  const finalAmount = Math.floor(
    Number(calculatedFinalAmount.toFixed(2))
  );

  return {
    courseFee: Number(normalizedCourseFee.toFixed(2)),
    discountType: normalizedDiscountType,
    discountValue: Number(normalizedDiscountValue.toFixed(2)),
    discountAmount: Number(discountAmount.toFixed(2)),
    taxableAmount: Number(taxableAmount.toFixed(2)),
    gstAmount: Number(normalizedGstAmount.toFixed(2)),
    admissionFee: Number(normalizedAdmissionFee.toFixed(2)),
    finalAmount: Number(finalAmount.toFixed(2)),
  };
};

const populateAdmission = (query) =>
  query
    .populate(
      "student_id",
      "rollNo firstName surname fatherName motherName relationship dob gender mobile alternateMobile email address pincode profileImage signature"
    )
    .populate(
      "course_id",
      "courseTitle courseType certificateDiploma price mrp"
    )
    .populate(
      "batch_id",
      "batch_name max_seats available_seats status course_id"
    );

/*
 * GET /api/tenant/admissions
 */
export const getTenantAdmissions = async (req, res, next) => {
  try {
    const StudentAdmission = getModel(req, "StudentAdmission");
    const Student = getModel(req, "Student");
    const Course = getModel(req, "Course");
    const Batch = getModel(req, "Batch");

    const {
      search = "",
      student_id = "",
      course_id = "",
      batch_id = "",
      status = "",
      admittedFrom = "",
      admittedTo = "",
      page = 1,
      limit = 10,
      sortBy = "admission_date",
      sortOrder = "desc",
    } = req.query;

    const pageNumber = Math.max(parseInt(page, 10) || 1, 1);
    const limitNumber = Math.min(
      Math.max(parseInt(limit, 10) || 10, 1),
      100
    );
    const skip = (pageNumber - 1) * limitNumber;

    const filter = {};

    for (const [field, value] of [
      ["student_id", student_id],
      ["course_id", course_id],
      ["batch_id", batch_id],
    ]) {
      if (value) {
        if (!isValidId(value)) {
          return sendError(
            res,
            400,
            `Invalid ${field.replace("_", " ")}.`,
            "INVALID_ADMISSION_FILTER"
          );
        }

        filter[field] = value;
      }
    }

    if (status) {
      if (!["Active", "Completed", "Dropped"].includes(status)) {
        return sendError(
          res,
          400,
          "Invalid admission status.",
          "INVALID_ADMISSION_STATUS"
        );
      }

      filter.status = status;
    }

    if (admittedFrom || admittedTo) {
      const dateFilter = {};

      if (admittedFrom) {
        const from = new Date(`${admittedFrom}T00:00:00.000Z`);

        if (Number.isNaN(from.getTime())) {
          return sendError(res, 400, "Invalid start date.");
        }

        dateFilter.$gte = from;
      }

      if (admittedTo) {
        const to = new Date(`${admittedTo}T23:59:59.999Z`);

        if (Number.isNaN(to.getTime())) {
          return sendError(res, 400, "Invalid end date.");
        }

        dateFilter.$lte = to;
      }

      if (
        dateFilter.$gte &&
        dateFilter.$lte &&
        dateFilter.$gte > dateFilter.$lte
      ) {
        return sendError(
          res,
          400,
          "Start date cannot be after end date."
        );
      }

      filter.admission_date = dateFilter;
    }

    const normalizedSearch = String(search).trim();

    if (normalizedSearch) {
      const searchRegex = new RegExp(
        escapeRegex(normalizedSearch),
        "i"
      );

      // These searches are tenant-scoped model queries.
      const [students, courses, batches] = await Promise.all([
        Student.find({
          $or: [
            { rollNo: searchRegex },
            { firstName: searchRegex },
            { surname: searchRegex },
            { mobile: searchRegex },
            { email: searchRegex },
          ],
        }).select("_id"),

        Course.find({
          courseTitle: searchRegex,
        }).select("_id"),

        Batch.find({
          batch_name: searchRegex,
        }).select("_id"),
      ]);

      const searchConditions = [
        { course_type: searchRegex },
        { referral_source: searchRegex },
        { remark: searchRegex },
      ];

      if (students.length) {
        searchConditions.push({
          student_id: { $in: students.map((item) => item._id) },
        });
      }

      if (courses.length) {
        searchConditions.push({
          course_id: { $in: courses.map((item) => item._id) },
        });
      }

      if (batches.length) {
        searchConditions.push({
          batch_id: { $in: batches.map((item) => item._id) },
        });
      }

      filter.$and = [
        ...(filter.$and || []),
        { $or: searchConditions },
      ];
    }

    const allowedSortFields = [
      "admission_date",
      "createdAt",
      "final_amount",
      "paid_amount",
      "status",
    ];

    const safeSortBy = allowedSortFields.includes(sortBy)
      ? sortBy
      : "admission_date";

    const safeSortOrder = sortOrder === "asc" ? 1 : -1;

    const [total, admissions] = await Promise.all([
      StudentAdmission.countDocuments(filter),

      populateAdmission(
        StudentAdmission.find(filter)
          .sort({
            [safeSortBy]: safeSortOrder,
            _id: safeSortOrder,
          })
          .skip(skip)
          .limit(limitNumber)
      ),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        admissions,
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
 * GET /api/tenant/admissions/:id
 */
export const getTenantAdmission = async (req, res, next) => {
  try {
    const StudentAdmission = getModel(req, "StudentAdmission");
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid admission ID.");
    }

    const admission = await populateAdmission(
      StudentAdmission.findById(id)
    );

    if (!admission) {
      return sendError(res, 404, "Admission not found.");
    }

    return res.status(200).json({
      success: true,
      data: admission,
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * POST /api/tenant/admissions
 */
export const createTenantAdmission = async (req, res, next) => {
  try {
    const StudentAdmission = getModel(req, "StudentAdmission");
    const Student = getModel(req, "Student");
    const Course = getModel(req, "Course");
    const Batch = getModel(req, "Batch");

    const {
      student_id,
      course_id,
      batch_id,
      course_type = "",
      course_fee,
      discount_type = "Amount",
      discount_value = 0,
      is_gst_taken = false,
      gst_amount = 0,
      admission_fee = 0,
      paid_amount = 0,
      admission_date,
      referral_source = "",
      status = "Active",
      remark = "",
    } = req.body;

    if (
      !isValidId(student_id) ||
      !isValidId(course_id) ||
      !isValidId(batch_id)
    ) {
      return sendError(
        res,
        400,
        "Valid student, course and batch IDs are required."
      );
    }

    const [student, course, batch] = await Promise.all([
      Student.findById(student_id),
      Course.findById(course_id),
      Batch.findById(batch_id),
    ]);

    if (!student) {
      return sendError(res, 404, "Student not found.");
    }

    if (!course) {
      return sendError(res, 404, "Course not found.");
    }

    if (!batch) {
      return sendError(res, 404, "Batch not found.");
    }

    if (String(batch.course_id) !== String(course._id)) {
      return sendError(
        res,
        400,
        "Selected batch does not belong to the selected course."
      );
    }

    const resolvedCourseFee =
      course_fee !== undefined && course_fee !== ""
        ? Number(course_fee)
        : Number(course.price || 0);

    const normalizedIsGstTaken =
      is_gst_taken === true || is_gst_taken === "true";

    const calculations = calculateTenantAdmissionAmounts({
      courseFee: resolvedCourseFee,
      discountType: discount_type,
      discountValue: discount_value,
      isGstTaken: normalizedIsGstTaken,
      gstAmount: gst_amount,
      admissionFee: admission_fee,
    });

    const normalizedPaidAmount = Math.max(
      Number(paid_amount) || 0,
      0
    );

    if (normalizedPaidAmount > calculations.finalAmount) {
      return sendError(
        res,
        400,
        "Paid amount cannot be greater than final amount."
      );
    }

    const admission = await StudentAdmission.create({
      student_id,
      course_id,
      batch_id,
      course_type: course_type?.trim() || course.courseType || "",
      course_fee: calculations.courseFee,
      discount_type: calculations.discountType,
      discount_value: calculations.discountValue,
      is_gst_taken: normalizedIsGstTaken,
      gst_amount: calculations.gstAmount,
      final_amount: calculations.finalAmount,
      admission_fee: calculations.admissionFee,
      paid_amount: normalizedPaidAmount,
      admission_date,
      referral_source: referral_source?.trim() || "",
      status,
      remark: remark?.trim() || "",
    });

    const populatedAdmission = await populateAdmission(
      StudentAdmission.findById(admission._id)
    );

    return res.status(201).json({
      success: true,
      message: "Admission created successfully.",
      data: populatedAdmission,
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * PUT /api/tenant/admissions/:id
 */
export const updateTenantAdmission = async (req, res, next) => {
  try {
    const StudentAdmission = getModel(req, "StudentAdmission");
    const Student = getModel(req, "Student");
    const Course = getModel(req, "Course");
    const Batch = getModel(req, "Batch");

    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid admission ID.");
    }

    const admission = await StudentAdmission.findById(id);

    if (!admission) {
      return sendError(res, 404, "Admission not found.");
    }

    const {
      student_id,
      course_id,
      batch_id,
      course_type,
      course_fee,
      discount_type,
      discount_value,
      is_gst_taken,
      gst_amount,
      admission_fee,
      paid_amount,
      admission_date,
      referral_source,
      status,
      remark,
    } = req.body;

    const resolvedStudentId = student_id || admission.student_id;
    const resolvedCourseId = course_id || admission.course_id;
    const resolvedBatchId = batch_id || admission.batch_id;

    if (
      !isValidId(resolvedStudentId) ||
      !isValidId(resolvedCourseId) ||
      !isValidId(resolvedBatchId)
    ) {
      return sendError(
        res,
        400,
        "Valid student, course and batch IDs are required."
      );
    }

    const [student, course, batch] = await Promise.all([
      Student.findById(resolvedStudentId),
      Course.findById(resolvedCourseId),
      Batch.findById(resolvedBatchId),
    ]);

    if (!student) {
      return sendError(res, 404, "Student not found.");
    }

    if (!course) {
      return sendError(res, 404, "Course not found.");
    }

    if (!batch) {
      return sendError(res, 404, "Batch not found.");
    }

    if (String(batch.course_id) !== String(course._id)) {
      return sendError(
        res,
        400,
        "Selected batch does not belong to the selected course."
      );
    }

    const resolvedCourseFee =
      course_fee !== undefined
        ? Number(course_fee)
        : admission.course_fee;

    const resolvedDiscountType =
      discount_type || admission.discount_type;

    const resolvedDiscountValue =
      discount_value !== undefined
        ? Number(discount_value)
        : admission.discount_value;

    const resolvedGstTaken =
      is_gst_taken !== undefined
        ? is_gst_taken === true || is_gst_taken === "true"
        : admission.is_gst_taken;

    const resolvedGstAmount =
      gst_amount !== undefined
        ? Number(gst_amount)
        : admission.gst_amount;

    const resolvedAdmissionFee =
      admission_fee !== undefined
        ? Number(admission_fee)
        : admission.admission_fee;

    const calculations = calculateTenantAdmissionAmounts({
      courseFee: resolvedCourseFee,
      discountType: resolvedDiscountType,
      discountValue: resolvedDiscountValue,
      isGstTaken: resolvedGstTaken,
      gstAmount: resolvedGstAmount,
      admissionFee: resolvedAdmissionFee,
    });

    const resolvedPaidAmount =
      paid_amount !== undefined
        ? Math.max(Number(paid_amount) || 0, 0)
        : admission.paid_amount;

    const paidAmountWasChanged =
      paid_amount !== undefined &&
      Number(paid_amount) !== Number(admission.paid_amount || 0);

    // Preserve the legacy update behavior.
    if (
      paidAmountWasChanged &&
      resolvedPaidAmount > calculations.finalAmount
    ) {
      return sendError(
        res,
        400,
        "Paid amount cannot be greater than final amount."
      );
    }

    admission.student_id = resolvedStudentId;
    admission.course_id = resolvedCourseId;
    admission.batch_id = resolvedBatchId;

    admission.course_type =
      course_type !== undefined
        ? course_type.trim()
        : admission.course_type;

    admission.course_fee = calculations.courseFee;
    admission.discount_type = calculations.discountType;
    admission.discount_value = calculations.discountValue;
    admission.is_gst_taken = resolvedGstTaken;
    admission.gst_amount = calculations.gstAmount;
    admission.final_amount = calculations.finalAmount;
    admission.admission_fee = calculations.admissionFee;
    admission.paid_amount = resolvedPaidAmount;

    if (admission_date !== undefined) {
      admission.admission_date = admission_date;
    }

    if (referral_source !== undefined) {
      admission.referral_source = referral_source.trim();
    }

    if (status !== undefined) {
      admission.status = status;
    }

    if (remark !== undefined) {
      admission.remark = remark.trim();
    }

    await admission.save();

    const populatedAdmission = await populateAdmission(
      StudentAdmission.findById(id)
    );

    return res.status(200).json({
      success: true,
      message: "Admission updated successfully.",
      data: populatedAdmission,
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * DELETE /api/tenant/admissions/:id
 */
export const deleteTenantAdmission = async (req, res, next) => {
  try {
    const StudentAdmission = getModel(req, "StudentAdmission");
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid admission ID.");
    }

    const admission = await StudentAdmission.findById(id);

    if (!admission) {
      return sendError(res, 404, "Admission not found.");
    }

    await admission.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Admission deleted successfully.",
    });
  } catch (error) {
    return next(error);
  }
};
