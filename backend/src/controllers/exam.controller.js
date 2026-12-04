
import mongoose from "mongoose";

import Exam from "../models/Exam.js";
import Course from "../models/Course.js";
import Subject from "../models/Subject.js";

const isValidId = (id) => mongoose.isValidObjectId(id);

const sendError = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

// Always obtain institute ownership from trusted backend middleware.
// Never use instituteId supplied in req.body or req.query.
const getInstituteId = (req) => {
  const instituteId = req.institute?.instituteId;

  if (!instituteId || !isValidId(String(instituteId))) {
    return null;
  }

  return instituteId;
};

const requireInstitute = (req, res) => {
  const instituteId = getInstituteId(req);

  if (!instituteId) {
    sendError(
      res,
      403,
      "Institute context is missing or invalid. Please log in again."
    );
    return null;
  }

  return instituteId;
};

const normalizePayload = (body = {}) => {
  const course_id = String(body.course_id || "").trim();
  const totalQuestions = Number(body.totalQuestions);
  const totalMarks = Number(body.totalMarks);
  const selectedQuestions = body.selectedQuestions;

  if (!isValidId(course_id)) {
    return { error: "Please select a valid course." };
  }

  if (
    !Number.isInteger(totalQuestions) ||
    totalQuestions < 1 ||
    totalQuestions > 500
  ) {
    return {
      error: "Total questions must be between 1 and 500.",
    };
  }

  if (
    !Number.isFinite(totalMarks) ||
    totalMarks <= 0 ||
    totalMarks > 100000
  ) {
    return {
      error: "Total marks must be greater than zero.",
    };
  }

  if (!Array.isArray(selectedQuestions)) {
    return {
      error: "Please select exam questions.",
    };
  }

  if (selectedQuestions.length !== totalQuestions) {
    return {
      error: `Select exactly ${totalQuestions} questions.`,
    };
  }

  const normalizedQuestions = [];
  const seen = new Set();

  for (const item of selectedQuestions) {
    const subject_id = String(item?.subject_id || "");
    const question_id = String(item?.question_id || "");

    if (!isValidId(subject_id) || !isValidId(question_id)) {
      return {
        error: "A selected question has an invalid ID.",
      };
    }

    const key = `${subject_id}:${question_id}`;

    if (seen.has(key)) {
      return {
        error: "Duplicate questions are not allowed.",
      };
    }

    seen.add(key);

    normalizedQuestions.push({
      subject_id,
      question_id,
    });
  }

  return {
    data: {
      course_id,
      totalQuestions,
      totalMarks,
      marksPerQuestion: Number(
        (totalMarks / totalQuestions).toFixed(6)
      ),
      selectedQuestions: normalizedQuestions,
    },
  };
};

// Verify that the course, subjects and selected MCQs
// all belong to the authenticated institute.
const validateQuestionRelationships = async (
  data,
  instituteId
) => {
  const course = await Course.findOne({
    _id: data.course_id,
    instituteId,
  })
    .select("courseTitle subjects")
    .lean();

  if (!course) {
    return {
      status: 404,
      message: "Selected course was not found.",
    };
  }

  const courseSubjectIds = new Set(
    (course.subjects || []).map((id) => String(id))
  );

  const subjectIds = [
    ...new Set(
      data.selectedQuestions.map((question) => question.subject_id)
    ),
  ];

  const subjects = await Subject.find({
    _id: { $in: subjectIds },
    instituteId,
  })
    .select("subjectName status questionBank")
    .lean();

  const subjectMap = new Map(
    subjects.map((subject) => [
      String(subject._id),
      subject,
    ])
  );

  for (const selected of data.selectedQuestions) {
    if (!courseSubjectIds.has(selected.subject_id)) {
      return {
        status: 400,
        message:
          "A selected question does not belong to a subject linked to this course.",
      };
    }

    const subject = subjectMap.get(selected.subject_id);

    if (!subject || subject.status !== "Active") {
      return {
        status: 400,
        message: "A selected subject is missing or inactive.",
      };
    }

    const questionExists = (subject.questionBank || []).some(
      (question) =>
        String(question._id) === selected.question_id
    );

    if (!questionExists) {
      return {
        status: 400,
        message:
          "A selected MCQ was not found in its subject Question Bank.",
      };
    }
  }

  return null;
};

// Populate only the course belonging to this institute.
const populateExam = (query, instituteId) =>
  query.populate({
    path: "course_id",
    select: "courseTitle courseType",
    match: { instituteId },
  });

// ======================================================
// GET ALL EXAMS
// GET /api/exams
// ======================================================
export const getExams = async (req, res, next) => {
  try {
    const instituteId = requireInstitute(req, res);

    if (!instituteId) return;

    const page = Math.max(
      Number(req.query.page) || 1,
      1
    );

    const limit = Math.min(
      Math.max(Number(req.query.limit) || 10, 1),
      100
    );

    // Every Exam query starts with institute ownership.
    const filter = {
      instituteId,
    };

    if (req.query.course_id) {
      if (!isValidId(req.query.course_id)) {
        return sendError(res, 400, "Invalid course ID.");
      }

      filter.course_id = req.query.course_id;
    }

    const [exams, total] = await Promise.all([
      populateExam(
        Exam.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        instituteId
      ).lean(),

      Exam.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      data: {
        exams,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// GET SINGLE EXAM
// GET /api/exams/:id
// ======================================================
export const getExamById = async (req, res, next) => {
  try {
    const instituteId = requireInstitute(req, res);

    if (!instituteId) return;

    if (!isValidId(req.params.id)) {
      return sendError(res, 400, "Invalid exam ID.");
    }

    const exam = await populateExam(
      Exam.findOne({
        _id: req.params.id,
        instituteId,
      }),
      instituteId
    ).lean();

    if (!exam || !exam.course_id) {
      return sendError(res, 404, "Exam not found.");
    }

    return res.json({
      success: true,
      data: exam,
    });
  } catch (error) {
    next(error);
  }
};

// ======================================================
// CREATE EXAM
// POST /api/exams
// ======================================================
export const createExam = async (req, res, next) => {
  try {
    const instituteId = requireInstitute(req, res);

    if (!instituteId) return;

    const normalized = normalizePayload(req.body);

    if (normalized.error) {
      return sendError(res, 400, normalized.error);
    }

    const data = normalized.data;

    const relationshipError =
      await validateQuestionRelationships(
        data,
        instituteId
      );

    if (relationshipError) {
      return sendError(
        res,
        relationshipError.status,
        relationshipError.message
      );
    }

    // Ownership is assigned by the backend only.
    const exam = await Exam.create({
      ...data,
      instituteId,
    });

    const populated = await populateExam(
      Exam.findOne({
        _id: exam._id,
        instituteId,
      }),
      instituteId
    ).lean();

    return res.status(201).json({
      success: true,
      message: "Exam created successfully.",
      data: populated,
    });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return sendError(res, 400, error.message);
    }

    next(error);
  }
};

// ======================================================
// UPDATE EXAM
// PATCH /api/exams/:id
// ======================================================
export const updateExam = async (req, res, next) => {
  try {
    const instituteId = requireInstitute(req, res);

    if (!instituteId) return;

    if (!isValidId(req.params.id)) {
      return sendError(res, 400, "Invalid exam ID.");
    }

    const existing = await Exam.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!existing) {
      return sendError(res, 404, "Exam not found.");
    }

    const normalized = normalizePayload(req.body);

    if (normalized.error) {
      return sendError(res, 400, normalized.error);
    }

    const data = normalized.data;

    const relationshipError =
      await validateQuestionRelationships(
        data,
        instituteId
      );

    if (relationshipError) {
      return sendError(
        res,
        relationshipError.status,
        relationshipError.message
      );
    }

    Object.assign(existing, data);

    // Preserve the original institute ownership.
    existing.instituteId = instituteId;

    await existing.save();

    const populated = await populateExam(
      Exam.findOne({
        _id: existing._id,
        instituteId,
      }),
      instituteId
    ).lean();

    return res.json({
      success: true,
      message: "Exam updated successfully.",
      data: populated,
    });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return sendError(res, 400, error.message);
    }

    next(error);
  }
};

// ======================================================
// DELETE EXAM
// DELETE /api/exams/:id
// ======================================================
export const deleteExam = async (req, res, next) => {
  try {
    const instituteId = requireInstitute(req, res);

    if (!instituteId) return;

    if (!isValidId(req.params.id)) {
      return sendError(res, 400, "Invalid exam ID.");
    }

    const exam = await Exam.findOneAndDelete({
      _id: req.params.id,
      instituteId,
    });

    if (!exam) {
      return sendError(res, 404, "Exam not found.");
    }

    return res.json({
      success: true,
      message: "Exam deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
