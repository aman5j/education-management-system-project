
import mongoose from "mongoose";
import { randomBytes, randomUUID } from "crypto";

import Certificate from "../models/Certificate.js";
import CertificateDesign from "../models/CertificateDesign.js";
import ExamResult from "../models/ExamResult.js";
import InstituteSettings from "../models/InstituteSettings.js";

import {
  buildCertificateVerificationUrl,
} from "../services/certificateVerificationUrl.service.js";

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const actorId = (req) =>
  req.user?._id || req.user?.id || null;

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

const makeCertificateNumber = () =>
  `ITTS-${new Date().getFullYear()}-${randomBytes(5)
    .toString("hex")
    .toUpperCase()}`;

const makeVerificationCode = () =>
  randomBytes(20).toString("hex").toUpperCase();

const makeDesignSnapshot = (design) => ({
  id: String(design._id),
  name: design.name,
  description: design.description || "",
  orientation: design.orientation,
  canvas: {
    width: Number(design.canvas?.width),
    height: Number(design.canvas?.height),
  },
  designConfiguration: design.designConfiguration || {},
  version: Number(design.version || 1),
});

const buildTokenValues = ({
  settings,
  result,
  certificate,
  verificationUrl,
}) => {
  const student = result.student_id;
  const course = result.course_id;
  const exam = result.exam_id;

  const values = {
    "{{institute.name}}": settings.instituteName || "",
    "{{institute.legalName}}": settings.legalName || "",
    "{{institute.address}}": settings.address || "",
    "{{institute.city}}": settings.city || "",
    "{{institute.state}}": settings.state || "",
    "{{institute.postalCode}}": settings.postalCode || "",
    "{{institute.country}}": settings.country || "",
    "{{institute.logo}}": settings.logoUrl || "",

    "{{institute.controllerName}}":
      settings.controllerName || "",

    "{{institute.controllerDesignation}}":
      settings.controllerDesignation || "",

    "{{institute.controllerSignature}}":
      settings.showControllerSignatureOnCertificate
        ? settings.controllerSignatureUrl || ""
        : "",

    "{{institute.ownerName}}":
      settings.showOwnerOnCertificate
        ? settings.ownerName || ""
        : "",

    "{{institute.ownerSignature}}":
      settings.showOwnerOnCertificate
        ? settings.ownerSignatureUrl || ""
        : "",

    "{{student.name}}": getStudentName(student),
    "{{student.rollNo}}": student.rollNo || "",
    "{{student.photo}}": student.profileImage || "",
    "{{student.signature}}": student.signature || "",

    "{{course.name}}": course.courseTitle || "",
    "{{course.duration}}": getCourseDuration(course),

    "{{certificate.number}}": certificate.certificateNo,
    "{{certificate.issueDate}}":
      certificate.issueDate.toISOString(),
    "{{certificate.verificationUrl}}": verificationUrl,
    "{{certificate.verificationCode}}":
      certificate.verificationCode,

    "{{result.totalMarks}}": String(
      Number(result.totalMarks ?? exam.totalMarks ?? 0)
    ),
    "{{result.obtainedMarks}}": String(
      Number(result.obtainedMarks || 0)
    ),
    "{{result.percentage}}": String(
      Number(result.percentage || 0)
    ),
    "{{result.grade}}": result.grade || "",
    "{{result.status}}": result.passStatus || "",
  };

  return values;
};

const validatePublishedResult = (result) => {
  if (!result) {
    return "Exam result not found.";
  }

  if (result.resultStatus !== "Published") {
    return "Only published exam results are eligible for certificates.";
  }

  if (result.attemptStatus !== "Submitted") {
    return "The student must submit the exam before a certificate can be generated.";
  }

  if (
    !result.student_id?._id ||
    !result.course_id?._id ||
    !result.exam_id?._id
  ) {
    return "The student, course or exam linked to this result could not be found in this institute.";
  }

  if (!getStudentName(result.student_id)) {
    return "The student's name is missing.";
  }

  if (!String(result.course_id.courseTitle || "").trim()) {
    return "The course name is missing.";
  }

  if (
    !Number.isFinite(Number(result.totalMarks)) ||
    Number(result.totalMarks) <= 0 ||
    !Number.isFinite(Number(result.obtainedMarks)) ||
    !Number.isFinite(Number(result.percentage)) ||
    Number(result.percentage) < 0 ||
    Number(result.percentage) > 100
  ) {
    return "The published result contains invalid marks.";
  }

  return "";
};

/**
 * POST /api/certificates/reserve/:resultId
 *
 * The browser uses this reservation to render the saved design and create
 * the PDF. This endpoint does not mark a certificate as Generated.
 */
export const reserveCertificateGeneration = async (
  req,
  res,
  next
) => {
  const generationToken = randomUUID();

  try {
    const instituteId = req.institute?.instituteId;
    const { resultId } = req.params;
    const designId = String(req.body?.designId || "").trim();

    if (!instituteId || !mongoose.isValidObjectId(instituteId)) {
      return fail(res, 400, "Institute context is missing or invalid.");
    }

    if (!mongoose.isValidObjectId(resultId)) {
      return fail(res, 400, "Invalid exam result ID.");
    }

    if (!mongoose.isValidObjectId(designId)) {
      return fail(res, 400, "Please select a valid certificate design.");
    }

    const [result, design, settings] = await Promise.all([
      ExamResult.findOne({
        _id: resultId,
        instituteId,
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
          select: "totalQuestions totalMarks",
          match: { instituteId },
        })
        .lean(),

      CertificateDesign.findOne({
        _id: designId,
        instituteId,
        status: "Active",
      }).lean(),

      InstituteSettings.findOne({
        key: "default",
        instituteId,
      }).lean(),
    ]);

    const resultError = validatePublishedResult(result);

    if (resultError) {
      return fail(res, result ? 409 : 404, resultError);
    }

    if (!design) {
      return fail(
        res,
        404,
        "The selected active certificate design was not found for this institute."
      );
    }

    if (!design.designConfiguration?.fabric) {
      return fail(
        res,
        409,
        "The selected certificate design has no saved layout. Open the design editor and save it first."
      );
    }

    if (!settings?.instituteName) {
      return fail(
        res,
        409,
        "Institute name/settings are missing. Complete Institute Profile first."
      );
    }

    // Validate the public verification URL configuration before
    // creating or reclaiming a generation reservation.
    try {
    buildCertificateVerificationUrl("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    } catch (error) {
    return fail(
        res,
        500,
        error.message || "Certificate verification URL configuration is invalid."
    );
    }

    const performer = actorId(req);
    const now = new Date();

    const passStatus =
      result.passStatus === "Pass" ? "Pass" : "Fail";

    const certificateType =
      passStatus === "Pass"
        ? "COURSE_COMPLETION"
        : "EXAM_PARTICIPATION";

    const designSnapshot = makeDesignSnapshot(design);

    const snapshotFields = {
      certificateDesignId: design._id,
      certificateDesignVersion: Number(design.version || 1),
      certificateDesignSnapshot: designSnapshot,
    };

    let certificate = await Certificate.findOne({
      exam_result_id: result._id,
      instituteId,
    }).select("+generationToken");

    if (certificate?.generationState === "Generated") {
      return fail(
        res,
        409,
        "A certificate has already been generated for this result."
      );
    }

    if (
      certificate?.generationState === "Generating"
    ) {
      const lockMinutes = Math.max(
        Number(
          process.env.CERTIFICATE_GENERATION_LOCK_MINUTES || 15
        ),
        1
      );

      const staleBefore = new Date(
        Date.now() - lockMinutes * 60 * 1000
      );

      if (
        certificate.generationStartedAt &&
        certificate.generationStartedAt > staleBefore
      ) {
        return fail(
          res,
          409,
          "Certificate generation is already in progress. Please wait before trying again."
        );
      }

      const recovered = await Certificate.findOneAndUpdate(
        {
          _id: certificate._id,
          instituteId,
          generationState: "Generating",
          generationStartedAt: { $lte: staleBefore },
        },
        {
          $set: {
            generationStartedAt: now,
            generationToken,
            generationError: "",
            ...snapshotFields,
          },
          $unset: {
            certificateStorageKey: 1,
            pdfChecksum: 1,
            pdfSize: 1,
          },
          $push: {
            auditHistory: {
              action: "GENERATING",
              performedBy: performer,
              performedAt: now,
              remarks: "Recovered an expired certificate generation reservation.",
            },
          },
        },
        {
          new: true,
          runValidators: true,
        }
      );

      if (!recovered) {
        return fail(
          res,
          409,
          "Certificate generation reservation was acquired by another request. Reload and try again."
        );
      }

      certificate = recovered;
    } else if (
      certificate?.generationState === "Failed"
    ) {
      certificate = await Certificate.findOneAndUpdate(
        {
          _id: certificate._id,
          instituteId,
          generationState: "Failed",
        },
        {
          $set: {
            generationState: "Generating",
            generationStartedAt: now,
            generationToken,
            generationError: "",
            certificateUrl: "",
            ...snapshotFields,
          },
          $unset: {
            certificateStorageKey: 1,
            pdfChecksum: 1,
            pdfSize: 1,
          },
          $push: {
            auditHistory: {
              action: "GENERATING",
              performedBy: performer,
              performedAt: now,
              remarks: "Retrying a failed certificate PDF generation.",
            },
          },
        },
        {
          new: true,
          runValidators: true,
        }
      );

      if (!certificate) {
        return fail(
          res,
          409,
          "Certificate retry was reserved by another request."
        );
      }
    } else if (!certificate) {
      try {
        certificate = await Certificate.create({
          instituteId,
          student_id: result.student_id._id,
          course_id: result.course_id._id,
          exam_id: result.exam_id._id,
          exam_result_id: result._id,

          certificateNo: makeCertificateNumber(),
          verificationCode: makeVerificationCode(),
          certificateType,

          studentNameSnapshot: getStudentName(result.student_id),
          rollNoSnapshot: result.student_id.rollNo || "",
          studentEmailSnapshot: result.student_id.email || "",
          studentPhotoSnapshot: result.student_id.profileImage || "",
          studentSignatureSnapshot: result.student_id.signature || "",

          courseNameSnapshot: result.course_id.courseTitle,
          courseDurationSnapshot: getCourseDuration(result.course_id),

          totalMarksSnapshot: Number(
            result.totalMarks ?? result.exam_id.totalMarks ?? 0
          ),
          obtainedMarksSnapshot: Number(result.obtainedMarks || 0),
          percentageSnapshot: Number(result.percentage || 0),
          gradeSnapshot: result.grade || "F",
          passStatusSnapshot: passStatus,
          resultPublishedAt: result.publishedAt || null,

          issueDate: now,

          generationState: "Generating",
          generationStartedAt: now,
          generationToken,

          status: "Generated",
          generatedBy: performer,

          ...snapshotFields,

          auditHistory: [
            {
              action: "GENERATING",
              performedBy: performer,
              performedAt: now,
              remarks: `${certificateType} certificate PDF generation reserved.`,
            },
          ],
        });
      } catch (createError) {
        if (createError.code === 11000) {
          return fail(
            res,
            409,
            "A certificate reservation already exists for this exam result. Reload the certificate list before retrying."
          );
        }

        throw createError;
      }
    }

    if (!certificate) {
      return fail(
        res,
        409,
        "Certificate generation reservation could not be created."
      );
    }

    const verificationUrl = buildCertificateVerificationUrl(
      certificate.verificationCode
    );

    const tokenValues = buildTokenValues({
      settings,
      result,
      certificate,
      verificationUrl,
    });

    return res.status(201).json({
      success: true,
      message: "Certificate generation reserved successfully.",
      data: {
        certificateId: String(certificate._id),
        certificateNo: certificate.certificateNo,
        verificationCode: certificate.verificationCode,
        reservationToken: generationToken,
        issueDate: certificate.issueDate,
        certificateType: certificate.certificateType,
        design: certificate.certificateDesignSnapshot,
        tokenValues,
      },
    });
  } catch (error) {
    if (/FRONTEND_PUBLIC_URL|FRONTEND_URL/.test(error.message || "")) {
      return fail(res, 500, error.message);
    }

    next(error);
  }
};
