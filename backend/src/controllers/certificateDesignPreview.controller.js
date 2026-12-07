
import mongoose from "mongoose";

import ExamResult from "../models/ExamResult.js";
import InstituteSettings from "../models/InstituteSettings.js";
import { buildCertificateVerificationUrl } from "../services/certificateVerificationUrl.service.js";

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const getStudentName = (student) =>
  [student?.firstName, student?.surname]
    .filter(Boolean)
    .join(" ")
    .trim();

const getCourseDuration = (course) => {
  if (!course?.duration || Number(course.duration) <= 0) {
    return "";
  }

  return `${course.duration} ${course.durationUnit || "Months"}`;
};

export const getCertificateDesignPreviewData = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { resultId } = req.params;

    if (!instituteId) {
      return fail(res, 400, "Institute context is missing.");
    }

    if (!mongoose.isValidObjectId(resultId)) {
      return fail(res, 400, "Invalid exam result ID.");
    }

    const result = await ExamResult.findOne({
      _id: resultId,
      instituteId,
      resultStatus: "Published",
      attemptStatus: "Submitted",
    })
      .populate({
        path: "student_id",
        select:
          "firstName surname rollNo email profileImage signature",
        match: { instituteId },
      })
      .populate({
        path: "course_id",
        select: "courseTitle duration durationUnit",
        match: { instituteId },
      })
      .populate({
        path: "exam_id",
        select: "totalMarks totalQuestions",
        match: { instituteId },
      })
      .lean();

    if (
      !result ||
      !result.student_id?._id ||
      !result.course_id?._id ||
      !result.exam_id?._id
    ) {
      return fail(
        res,
        404,
        "A published result with valid institute-owned student, course and exam records was not found."
      );
    }

    const settings = await InstituteSettings.findOne({
      key: "default",
      instituteId,
    }).lean();

    if (!settings) {
      return fail(
        res,
        409,
        "Institute settings were not found. Complete Institute Profile first."
      );
    }

    const studentName = getStudentName(result.student_id);

    if (!studentName || !result.course_id.courseTitle) {
      return fail(
        res,
        409,
        "Student name or course name is missing."
      );
    }

    const certificateNumber = "PREVIEW-CERTIFICATE";
    const verificationCode = "PREVIEW-ONLY-NOT-VALID";

    const values = {
      institute: {
        name: settings.instituteName || "",
        legalName: settings.legalName || "",
        address: settings.address || "",
        city: settings.city || "",
        state: settings.state || "",
        postalCode: settings.postalCode || "",
        country: settings.country || "",
        logo: settings.logoUrl || "",
        controllerName: settings.controllerName || "",
        controllerDesignation:
          settings.controllerDesignation || "",
        controllerSignature:
          settings.showControllerSignatureOnCertificate
            ? settings.controllerSignatureUrl || ""
            : "",
        ownerName: settings.showOwnerOnCertificate
          ? settings.ownerName || ""
          : "",
        ownerSignature: settings.showOwnerOnCertificate
          ? settings.ownerSignatureUrl || ""
          : "",
      },

      student: {
        name: studentName,
        rollNo: result.student_id.rollNo || "",
        email: result.student_id.email || "",
        photo: result.student_id.profileImage || "",
        signature: result.student_id.signature || "",
      },

      course: {
        name: result.course_id.courseTitle || "",
        duration: getCourseDuration(result.course_id),
      },

      certificate: {
        number: certificateNumber,
        issueDate: new Date().toISOString(),
        verificationUrl: "",
        verificationCode,
      },

      result: {
        totalMarks: Number(
          result.totalMarks ?? result.exam_id.totalMarks ?? 0
        ),
        obtainedMarks: Number(result.obtainedMarks || 0),
        percentage: Number(result.percentage || 0),
        grade: result.grade || "",
        status: result.passStatus || "",
      },
    };

    // Preview-only URL. It is deliberately not a real verification URL.
    // A real QR and verification code are created during certificate issuance.
    const tokenValues = {
      "{{institute.name}}": values.institute.name,
      "{{institute.legalName}}": values.institute.legalName,
      "{{institute.address}}": values.institute.address,
      "{{institute.city}}": values.institute.city,
      "{{institute.state}}": values.institute.state,
      "{{institute.postalCode}}": values.institute.postalCode,
      "{{institute.country}}": values.institute.country,
      "{{institute.logo}}": values.institute.logo,
      "{{institute.controllerName}}":
        values.institute.controllerName,
      "{{institute.controllerDesignation}}":
        values.institute.controllerDesignation,
      "{{institute.controllerSignature}}":
        values.institute.controllerSignature,
      "{{institute.ownerName}}": values.institute.ownerName,
      "{{institute.ownerSignature}}":
        values.institute.ownerSignature,

      "{{student.name}}": values.student.name,
      "{{student.rollNo}}": values.student.rollNo,
      "{{student.photo}}": values.student.photo,
      "{{student.signature}}": values.student.signature,

      "{{course.name}}": values.course.name,
      "{{course.duration}}": values.course.duration,

      "{{certificate.number}}": values.certificate.number,
      "{{certificate.issueDate}}": values.certificate.issueDate,

      "{{result.totalMarks}}": String(values.result.totalMarks),
      "{{result.obtainedMarks}}": String(
        values.result.obtainedMarks
      ),
      "{{result.percentage}}": String(values.result.percentage),
      "{{result.grade}}": values.result.grade,
      "{{result.status}}": values.result.status,
    };

    return res.status(200).json({
      success: true,
      message: "Certificate preview data loaded successfully.",
      data: {
        previewOnly: true,
        resultId: String(result._id),
        values,
        tokenValues,
      },
    });
  } catch (error) {
    next(error);
  }
};
