import mongoose from "mongoose";

import DocumentDesign from "../models/DocumentDesign.js";
import Certificate from "../models/Certificate.js";
import CertificateDesign from "../models/CertificateDesign.js";
import InstituteSettings from "../models/InstituteSettings.js";
import Payment from "../models/Payment.js";
import StudentAdmission from "../models/StudentAdmission.js";
import Student from "../models/Student.js";
import Course from "../models/Course.js";
import Batch from "../models/Batch.js";
import Exam from "../models/Exam.js";
import HallTicket from "../models/HallTicket.js";
import { ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL } from "../models/DocumentIssuance.js";
import { IssuanceServiceError } from "./documentIssuance.service.js";
import {
  FINGERPRINT_DOCUMENT_TYPES,
  computeDocumentContentFingerprint,
} from "./documentFingerprint.service.js";

export const DOCUMENT_ISSUANCE_CONTEXT_TYPES = FINGERPRINT_DOCUMENT_TYPES;

export const INSTITUTE_SETTINGS_FIELDS_BY_TYPE = Object.freeze({
  certificate: [
    "instituteName",
    "legalName",
    "registrationNumber",
    "address",
    "city",
    "state",
    "postalCode",
    "country",
    "phone",
    "email",
    "website",
    "controllerName",
    "controllerDesignation",
    "controllerSignatureUrl",
    "showControllerSignatureOnCertificate",
    "showOwnerOnCertificate",
    "ownerName",
    "logoUrl",
    "stampUrl",
    "ownerSignatureUrl",
  ],
  paymentReceipt: [
    "instituteName",
    "legalName",
    "registrationNumber",
    "address",
    "city",
    "state",
    "postalCode",
    "country",
    "phone",
    "alternatePhone",
    "email",
    "website",
    "ownerName",
    "logoUrl",
    "stampUrl",
    "ownerSignatureUrl",
  ],
  admissionForm: [
    "instituteName",
    "legalName",
    "registrationNumber",
    "designation",
    "email",
    "phone",
    "alternatePhone",
    "website",
    "address",
    "city",
    "state",
    "postalCode",
    "country",
    "ownerName",
    "logoUrl",
    "stampUrl",
    "ownerSignatureUrl",
  ],
  studentIdCard: [
    "instituteName",
    "legalName",
    "address",
    "city",
    "state",
    "postalCode",
    "phone",
    "website",
    "ownerName",
    "logoUrl",
    "stampUrl",
    "ownerSignatureUrl",
  ],
  hallTicket: [
    "instituteName",
    "legalName",
    "logoUrl",
    "address",
    "phone",
    "email",
    "website",
    "stampUrl",
    "ownerName",
    "ownerSignatureUrl",
  ],
});

// Keep related model imports referenced so Mongoose registers schemas cleanly.
const REGISTERED_RELATION_MODELS = Object.freeze({
  Certificate,
  Student,
  Course,
  Batch,
  Exam,
});

const createHttpError = (statusCode, message) =>
  new IssuanceServiceError(statusCode, message);

const validId = (value) => mongoose.isValidObjectId(value);

const normalizeIdString = (value) => {
  if (!value) return "";
  return String(value).trim().toLowerCase();
};

const pickString = (value) => {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return String(value);
};

const pickTrimmedString = (value, maxLength = 200) =>
  pickString(value).trim().slice(0, maxLength);

const pickNullableDate = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const pickFiniteNumberOrNull = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return Object.is(numeric, -0) ? 0 : numeric;
};

const resolveRemainingAmount = (admission) => {
  if (!admission || typeof admission !== "object") return null;

  const virtualRemaining = pickFiniteNumberOrNull(admission.remaining_amount);
  if (virtualRemaining !== null) {
    return virtualRemaining;
  }

  const finalAmount = pickFiniteNumberOrNull(admission.final_amount);
  if (finalAmount !== null) {
    const paidAmount = Number(admission.paid_amount || 0);
    return Number(Math.max(finalAmount - paidAmount, 0).toFixed(2));
  }

  return null;
};

const buildStudentDisplayName = (student) => {
  if (!student || typeof student !== "object") return "";
  return [student.firstName, student.surname]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");
};

const assertTenantOwnedDocument = (doc, instituteId, entityLabel, statusOnMismatch = 404) => {
  if (!doc || typeof doc !== "object") return null;
  if (
    doc.instituteId !== undefined &&
    doc.instituteId !== null &&
    normalizeIdString(doc.instituteId) !== normalizeIdString(instituteId)
  ) {
    throw createHttpError(
      statusOnMismatch,
      `${entityLabel} belongs to another institute.`
    );
  }
  return doc;
};

const validateDocumentType = (documentType) => {
  if (
    typeof documentType !== "string" ||
    !DOCUMENT_ISSUANCE_CONTEXT_TYPES.includes(documentType)
  ) {
    throw createHttpError(
      400,
      `Unsupported documentType "${String(
        documentType || ""
      )}". Supported types: ${DOCUMENT_ISSUANCE_CONTEXT_TYPES.join(", ")}.`
    );
  }
};

const hasVisibleQrPlaceholder = (layout) => {
  const objects = layout?.fabric?.objects;
  if (!Array.isArray(objects)) return false;

  return objects.some((obj) => {
    if (!obj || typeof obj !== "object" || obj.studioHidden) return false;
    const token =
      typeof obj.dynamicFieldToken === "string" && obj.dynamicFieldToken
        ? obj.dynamicFieldToken
        : typeof obj.token === "string"
        ? obj.token
        : "";
    if (token !== "{{verification.qr}}") return false;

    const kind = String(obj.dynamicFieldKind || "").toLowerCase();
    const type = String(obj.type || "").toLowerCase();
    return (
      kind === "image" ||
      type === "image-placeholder" ||
      type === "imageplaceholder" ||
      type === "group" ||
      type === "rect"
    );
  });
};

const buildCanonicalInstitutePayload = (documentType, instituteSettings) => {
  const fields = INSTITUTE_SETTINGS_FIELDS_BY_TYPE[documentType] || [];
  const source =
    instituteSettings && typeof instituteSettings === "object"
      ? instituteSettings
      : {};
  const result = {};

  for (const field of fields) {
    result[field] = pickString(source[field]);
  }

  return result;
};

const extractInstituteDisplayName = (instituteSettings) =>
  pickTrimmedString(
    instituteSettings?.instituteName || instituteSettings?.legalName || "",
    160
  );

export const buildCanonicalIssuanceSourceData = ({
  documentType,
  sourceRecord,
  instituteSettings = null,
} = {}) => {
  validateDocumentType(documentType);

  if (!sourceRecord || typeof sourceRecord !== "object" || Array.isArray(sourceRecord)) {
    throw createHttpError(
      400,
      "A valid sourceRecord object is required to build canonical source data."
    );
  }

  const institute = buildCanonicalInstitutePayload(
    documentType,
    instituteSettings
  );

  if (documentType === "certificate") {
    return {
      institute,
      certificate: {
        certificateNo: pickString(sourceRecord.certificateNo),
        certificateType: pickString(sourceRecord.certificateType),
        studentName: pickString(sourceRecord.studentNameSnapshot),
        rollNo: pickString(sourceRecord.rollNoSnapshot),
        studentEmail: pickString(sourceRecord.studentEmailSnapshot),
        studentPhoto: pickString(sourceRecord.studentPhotoSnapshot),
        studentSignature: pickString(sourceRecord.studentSignatureSnapshot),
        courseName: pickString(sourceRecord.courseNameSnapshot),
        courseDuration: pickString(sourceRecord.courseDurationSnapshot),
        totalMarks: pickFiniteNumberOrNull(
          sourceRecord.totalMarksSnapshot
        ),
        obtainedMarks: pickFiniteNumberOrNull(
          sourceRecord.obtainedMarksSnapshot
        ),
        percentage: pickFiniteNumberOrNull(
          sourceRecord.percentageSnapshot
        ),
        grade: pickString(sourceRecord.gradeSnapshot),
        passStatus: pickString(sourceRecord.passStatusSnapshot),
        resultPublishedAt: pickNullableDate(
          sourceRecord.resultPublishedAt
        ),
        issueDate: pickNullableDate(sourceRecord.issueDate),
        status: pickString(sourceRecord.status),
      },
    };
  }

  if (documentType === "paymentReceipt") {
    const student = sourceRecord.student_id || null;
    const admission = sourceRecord.admission_id || null;
    const course = admission?.course_id || null;
    const batch = admission?.batch_id || null;

    return {
      institute,
      payment: {
        receipt_no: pickString(sourceRecord.receipt_no),
        amount: pickFiniteNumberOrNull(sourceRecord.amount),
        payment_date: pickNullableDate(sourceRecord.payment_date),
        payment_mode: pickString(sourceRecord.payment_mode),
        status: pickString(sourceRecord.status),
        notes: pickString(sourceRecord.notes),
        createdAt: pickNullableDate(sourceRecord.createdAt),
      },
      student: student
        ? {
            rollNo: pickString(student.rollNo),
            firstName: pickString(student.firstName),
            surname: pickString(student.surname),
            fatherName: pickString(student.fatherName),
            motherName: pickString(student.motherName),
            mobile: pickString(student.mobile),
            email: pickString(student.email),
            profileImage: pickString(student.profileImage),
          }
        : null,
      admission: admission
        ? {
            admission_date: pickNullableDate(admission.admission_date),
            status: pickString(admission.status),
            course_type: pickString(admission.course_type),
            course_fee: pickFiniteNumberOrNull(admission.course_fee),
            discount_type: pickString(admission.discount_type),
            discount_value: pickFiniteNumberOrNull(admission.discount_value),
            gst_amount: pickFiniteNumberOrNull(admission.gst_amount),
            admission_fee: pickFiniteNumberOrNull(admission.admission_fee),
            final_amount: pickFiniteNumberOrNull(admission.final_amount),
            paid_amount: pickFiniteNumberOrNull(admission.paid_amount),
            remaining_amount: resolveRemainingAmount(admission),
          }
        : null,
      course: course
        ? {
            courseTitle: pickString(course.courseTitle),
            courseType: pickString(course.courseType),
            duration: pickFiniteNumberOrNull(course.duration),
            durationUnit: pickString(course.durationUnit),
          }
        : null,
      batch: batch
        ? {
            batch_name: pickString(batch.batch_name),
            status: pickString(batch.status),
          }
        : null,
    };
  }

  if (documentType === "admissionForm") {
    const student = sourceRecord.student_id || null;
    const course = sourceRecord.course_id || null;
    const batch = sourceRecord.batch_id || null;

    return {
      institute,
      admission: {
        admission_date: pickNullableDate(sourceRecord.admission_date),
        status: pickString(sourceRecord.status),
        course_type: pickString(sourceRecord.course_type),
        referral_source: pickString(sourceRecord.referral_source),
        remark: pickString(sourceRecord.remark),
        course_fee: pickFiniteNumberOrNull(sourceRecord.course_fee),
        discount_type: pickString(sourceRecord.discount_type),
        discount_value: pickFiniteNumberOrNull(sourceRecord.discount_value),
        is_gst_taken:
          typeof sourceRecord.is_gst_taken === "boolean"
            ? sourceRecord.is_gst_taken
            : sourceRecord.is_gst_taken === null ||
              sourceRecord.is_gst_taken === undefined
            ? null
            : Boolean(sourceRecord.is_gst_taken),
        gst_amount: pickFiniteNumberOrNull(sourceRecord.gst_amount),
        admission_fee: pickFiniteNumberOrNull(sourceRecord.admission_fee),
        final_amount: pickFiniteNumberOrNull(sourceRecord.final_amount),
        paid_amount: pickFiniteNumberOrNull(sourceRecord.paid_amount),
        remaining_amount: resolveRemainingAmount(sourceRecord),
      },
      student: student
        ? {
            rollNo: pickString(student.rollNo),
            firstName: pickString(student.firstName),
            surname: pickString(student.surname),
            fatherName: pickString(student.fatherName),
            motherName: pickString(student.motherName),
            relationship: pickString(student.relationship),
            dob: pickNullableDate(student.dob),
            gender: pickString(student.gender),
            mobile: pickString(student.mobile),
            alternateMobile: pickString(student.alternateMobile),
            email: pickString(student.email),
            address: pickString(student.address),
            pincode: pickString(student.pincode),
            profileImage: pickString(student.profileImage),
            signature: pickString(student.signature),
          }
        : null,
      course: course
        ? {
            courseTitle: pickString(course.courseTitle),
            courseType: pickString(course.courseType),
            courseCategory: pickString(course.courseCategory),
            duration: pickFiniteNumberOrNull(course.duration),
            durationUnit: pickString(course.durationUnit),
            mrp: pickFiniteNumberOrNull(course.mrp),
            price: pickFiniteNumberOrNull(course.price),
          }
        : null,
      batch: batch
        ? {
            batch_name: pickString(batch.batch_name),
            status: pickString(batch.status),
            max_seats: pickFiniteNumberOrNull(batch.max_seats),
            available_seats: pickFiniteNumberOrNull(batch.available_seats),
          }
        : null,
    };
  }

  if (documentType === "studentIdCard") {
    const student = sourceRecord.student_id || null;
    const course = sourceRecord.course_id || null;
    const batch = sourceRecord.batch_id || null;

    return {
      institute,
      admission: {
        admission_date: pickNullableDate(sourceRecord.admission_date),
        status: pickString(sourceRecord.status),
      },
      student: student
        ? {
            rollNo: pickString(student.rollNo),
            firstName: pickString(student.firstName),
            surname: pickString(student.surname),
            fatherName: pickString(student.fatherName),
            mobile: pickString(student.mobile),
            status: pickString(student.status),
            profileImage: pickString(student.profileImage),
          }
        : null,
      course: course
        ? {
            courseTitle: pickString(course.courseTitle),
          }
        : null,
      batch: batch
        ? {
            batch_name: pickString(batch.batch_name),
          }
        : null,
    };
  }

  // hallTicket
  const student = sourceRecord.student_id || null;
  const course = sourceRecord.course_id || null;
  const exam = sourceRecord.exam_id || null;

  return {
    institute,
    hallTicket: {
      hallTicketNo: pickString(sourceRecord.hallTicketNo),
      status: pickString(sourceRecord.status),
      createdAt: pickNullableDate(sourceRecord.createdAt),
      examDate: pickNullableDate(sourceRecord.examDate),
      reportingTime: pickString(sourceRecord.reportingTime),
      startTime: pickString(sourceRecord.startTime),
      endTime: pickString(sourceRecord.endTime),
    },
    student: student
      ? {
          rollNo: pickString(student.rollNo),
          firstName: pickString(student.firstName),
          surname: pickString(student.surname),
          fatherName: pickString(student.fatherName),
          profileImage: pickString(student.profileImage),
          signature: pickString(student.signature),
        }
      : null,
    course: course
      ? {
          courseTitle: pickString(course.courseTitle),
        }
      : null,
    exam: exam
      ? {
          totalQuestions: pickFiniteNumberOrNull(exam.totalQuestions),
          totalMarks: pickFiniteNumberOrNull(exam.totalMarks),
          marksPerQuestion: pickFiniteNumberOrNull(exam.marksPerQuestion),
        }
      : null,
  };
};

const resolveModel = (connection, injected, modelName, fallbackModel) => {
  if (injected) return injected;
  if (connection && connection.models?.[modelName]) {
    return connection.models[modelName];
  }
  return REGISTERED_RELATION_MODELS[modelName] || fallbackModel;
};

const runQueryAsLean = async (queryOrDoc) => {
  if (!queryOrDoc) return null;
  if (typeof queryOrDoc.lean === "function") {
    return queryOrDoc.lean();
  }
  return queryOrDoc;
};

export const createDocumentIssuanceContextService = ({
  connection = mongoose.connection,
  DocumentDesignModel,
  CertificateDesignModel,
  CertificateModel,
  InstituteSettingsModel,
  PaymentModel,
  StudentAdmissionModel,
  HallTicketModel,
} = {}) => {
  const DocumentDesignRepo = resolveModel(
    connection,
    DocumentDesignModel,
    "DocumentDesign",
    DocumentDesign
  );
  const CertificateDesignRepo = resolveModel(
    connection,
    CertificateDesignModel,
    "CertificateDesign",
    CertificateDesign
  );
  const CertificateRepo = resolveModel(
    connection,
    CertificateModel,
    "Certificate",
    Certificate
  );
  const InstituteSettingsRepo = resolveModel(
    connection,
    InstituteSettingsModel,
    "InstituteSettings",
    InstituteSettings
  );
  const PaymentRepo = resolveModel(connection, PaymentModel, "Payment", Payment);
  const StudentAdmissionRepo = resolveModel(
    connection,
    StudentAdmissionModel,
    "StudentAdmission",
    StudentAdmission
  );
  const HallTicketRepo = resolveModel(
    connection,
    HallTicketModel,
    "HallTicket",
    HallTicket
  );

  const loadAuthoritativeIssuanceSource = async ({
    instituteId,
    documentType,
    sourceRecordId,
  } = {}) => {
    if (!validId(instituteId)) {
      throw createHttpError(400, "Valid instituteId is required.");
    }
    validateDocumentType(documentType);
    if (!validId(sourceRecordId)) {
      throw createHttpError(400, "Valid sourceRecordId is required.");
    }

    const instituteFields = INSTITUTE_SETTINGS_FIELDS_BY_TYPE[documentType] || [];
    const settingsQuery = InstituteSettingsRepo.findOne({ instituteId });
    if (typeof settingsQuery?.select === "function") {
      settingsQuery.select(instituteFields.join(" "));
    }
    const settings = await runQueryAsLean(settingsQuery);
    assertTenantOwnedDocument(settings, instituteId, "Institute settings", 403);
    const instituteName = extractInstituteDisplayName(settings);

    if (documentType === "certificate") {
      const certificateQuery = CertificateRepo.findOne({
        _id: sourceRecordId,
        instituteId,
      });

      if (typeof certificateQuery?.select === "function") {
        certificateQuery.select(
          [
            "_id",
            "instituteId",
            "certificateNo",
            "verificationCode",
            "certificateType",
            "studentNameSnapshot",
            "rollNoSnapshot",
            "studentEmailSnapshot",
            "studentPhotoSnapshot",
            "studentSignatureSnapshot",
            "courseNameSnapshot",
            "courseDurationSnapshot",
            "totalMarksSnapshot",
            "obtainedMarksSnapshot",
            "percentageSnapshot",
            "gradeSnapshot",
            "passStatusSnapshot",
            "resultPublishedAt",
            "issueDate",
            "status",
            "generationState",
          ].join(" ")
        );
      }

      const certificate = await runQueryAsLean(certificateQuery);

      if (!certificate) {
        throw createHttpError(
          404,
          "Certificate record not found for this institute."
        );
      }

      assertTenantOwnedDocument(
        certificate,
        instituteId,
        "Certificate",
        404
      );

      if (certificate.status === "Revoked") {
        throw createHttpError(
          409,
          "Cannot issue or reuse a document for a revoked certificate."
        );
      }

      if (certificate.generationState !== "Generated") {
        throw createHttpError(
          409,
          "Certificate PDF must be successfully generated before official issuance."
        );
      }

      const canonicalSourceData = buildCanonicalIssuanceSourceData({
        documentType,
        sourceRecord: certificate,
        instituteSettings: settings,
      });

      return {
        sourceDocumentNumber: pickTrimmedString(
          certificate.certificateNo,
          120
        ),
        canonicalSourceData,
        sourceSnapshot: {
          recipientName: pickTrimmedString(
            certificate.studentNameSnapshot,
            160
          ),
          recipientCode: pickTrimmedString(
            certificate.rollNoSnapshot,
            80
          ),
          documentNumber: pickTrimmedString(
            certificate.certificateNo,
            120
          ),
          courseTitle: pickTrimmedString(
            certificate.courseNameSnapshot,
            200
          ),
          instituteName,
          issuedDateLabel: pickNullableDate(
            certificate.issueDate
          ) || "",
          extraSummary: {
            certificateType: pickTrimmedString(
              certificate.certificateType,
              60
            ),
            grade: pickTrimmedString(
              certificate.gradeSnapshot,
              30
            ),
            passStatus: pickTrimmedString(
              certificate.passStatusSnapshot,
              20
            ),
          },
        },
      };
    }

    if (documentType === "paymentReceipt") {
      const paymentQuery = PaymentRepo.findOne({
        _id: sourceRecordId,
        instituteId,
      });
      if (typeof paymentQuery?.select === "function") {
        paymentQuery.select(
          "_id instituteId receipt_no amount payment_date payment_mode status notes createdAt student_id admission_id"
        );
      }
      if (typeof paymentQuery?.populate === "function") {
        paymentQuery
          .populate({
            path: "student_id",
            select:
              "_id instituteId rollNo firstName surname fatherName motherName mobile email profileImage",
            match: { instituteId },
          })
          .populate({
            path: "admission_id",
            select:
              "_id instituteId student_id course_id batch_id course_type course_fee discount_type discount_value gst_amount admission_fee final_amount paid_amount admission_date status",
            match: { instituteId },
            populate: [
              {
                path: "course_id",
                select: "_id instituteId courseTitle courseType duration durationUnit",
                match: { instituteId },
              },
              {
                path: "batch_id",
                select: "_id instituteId batch_name status",
                match: { instituteId },
              },
            ],
          });
      }

      const payment = await runQueryAsLean(paymentQuery);
      if (!payment) {
        throw createHttpError(404, "Payment record not found for this institute.");
      }
      assertTenantOwnedDocument(payment, instituteId, "Payment record", 404);

      if (payment.status !== "Verified") {
        throw createHttpError(
          409,
          "Payment Receipt issuances require a Verified payment record."
        );
      }

      const student =
        payment.student_id && typeof payment.student_id === "object"
          ? assertTenantOwnedDocument(
              payment.student_id,
              instituteId,
              "Linked student",
              409
            )
          : null;
      if (!student) {
        throw createHttpError(
          409,
          "Payment receipt cannot be issued because the linked student record is missing."
        );
      }

      const admission =
        payment.admission_id && typeof payment.admission_id === "object"
          ? assertTenantOwnedDocument(
              payment.admission_id,
              instituteId,
              "Linked admission",
              409
            )
          : null;
      if (!admission) {
        throw createHttpError(
          409,
          "Payment receipt cannot be issued because the linked admission record is missing."
        );
      }

      const course =
        admission.course_id && typeof admission.course_id === "object"
          ? assertTenantOwnedDocument(
              admission.course_id,
              instituteId,
              "Linked course",
              409
            )
          : null;
      const batch =
        admission.batch_id && typeof admission.batch_id === "object"
          ? assertTenantOwnedDocument(
              admission.batch_id,
              instituteId,
              "Linked batch",
              409
            )
          : null;

      const canonicalSourceData = buildCanonicalIssuanceSourceData({
        documentType,
        sourceRecord: {
          ...payment,
          student_id: student,
          admission_id: {
            ...admission,
            course_id: course,
            batch_id: batch,
          },
        },
        instituteSettings: settings,
      });

      return {
        sourceDocumentNumber: pickTrimmedString(payment.receipt_no, 120),
        canonicalSourceData,
        sourceSnapshot: {
          recipientName: pickTrimmedString(buildStudentDisplayName(student), 160),
          recipientCode: pickTrimmedString(student.rollNo, 80),
          documentNumber: pickTrimmedString(payment.receipt_no, 120),
          courseTitle: pickTrimmedString(course?.courseTitle, 200),
          instituteName,
          issuedDateLabel: "",
          extraSummary: {
            paymentMode: pickTrimmedString(payment.payment_mode, 40),
          },
        },
      };
    }

    if (documentType === "admissionForm" || documentType === "studentIdCard") {
      const admissionQuery = StudentAdmissionRepo.findOne({
        _id: sourceRecordId,
        instituteId,
      });

      if (typeof admissionQuery?.select === "function") {
        admissionQuery.select(
          documentType === "admissionForm"
            ? "_id instituteId student_id course_id batch_id admission_date status course_type referral_source remark course_fee discount_type discount_value is_gst_taken gst_amount admission_fee final_amount paid_amount"
            : "_id instituteId student_id course_id batch_id admission_date status"
        );
      }

      if (typeof admissionQuery?.populate === "function") {
        admissionQuery
          .populate({
            path: "student_id",
            select:
              documentType === "admissionForm"
                ? "_id instituteId rollNo firstName surname fatherName motherName relationship dob gender mobile alternateMobile email address pincode profileImage signature status"
                : "_id instituteId rollNo firstName surname fatherName mobile status profileImage",
            match: { instituteId },
          })
          .populate({
            path: "course_id",
            select:
              documentType === "admissionForm"
                ? "_id instituteId courseTitle courseType courseCategory duration durationUnit price mrp"
                : "_id instituteId courseTitle",
            match: { instituteId },
          })
          .populate({
            path: "batch_id",
            select:
              documentType === "admissionForm"
                ? "_id instituteId batch_name max_seats available_seats status"
                : "_id instituteId batch_name",
            match: { instituteId },
          });
      }

      const admission = await runQueryAsLean(admissionQuery);
      if (!admission) {
        throw createHttpError(
          404,
          "Student admission record not found for this institute."
        );
      }
      assertTenantOwnedDocument(admission, instituteId, "Student admission", 404);

      if (admission.status === "Dropped") {
        throw createHttpError(
          409,
          "Cannot create an issuance for a Dropped admission record."
        );
      }

      const student =
        admission.student_id && typeof admission.student_id === "object"
          ? assertTenantOwnedDocument(
              admission.student_id,
              instituteId,
              "Linked student",
              409
            )
          : null;

      if (!student) {
        throw createHttpError(
          409,
          `${
            documentType === "studentIdCard"
              ? "Student ID Card"
              : "Admission Form"
          } issuance requires a linked student record.`
        );
      }

      if (documentType === "studentIdCard" && student.status !== "active") {
        throw createHttpError(
          409,
          "Cannot create a Student ID Card issuance for an inactive student."
        );
      }

      const course =
        admission.course_id && typeof admission.course_id === "object"
          ? assertTenantOwnedDocument(
              admission.course_id,
              instituteId,
              "Linked course",
              409
            )
          : null;
      if (!course) {
        throw createHttpError(
          409,
          `${
            documentType === "studentIdCard"
              ? "Student ID Card"
              : "Admission Form"
          } issuance requires a linked course record.`
        );
      }

      const batch =
        admission.batch_id && typeof admission.batch_id === "object"
          ? assertTenantOwnedDocument(
              admission.batch_id,
              instituteId,
              "Linked batch",
              409
            )
          : null;
      if (!batch) {
        throw createHttpError(
          409,
          `${
            documentType === "studentIdCard"
              ? "Student ID Card"
              : "Admission Form"
          } issuance requires a linked batch record.`
        );
      }

      const canonicalSourceData = buildCanonicalIssuanceSourceData({
        documentType,
        sourceRecord: {
          ...admission,
          student_id: student,
          course_id: course,
          batch_id: batch,
        },
        instituteSettings: settings,
      });

      const rollNo = pickTrimmedString(student.rollNo, 120);

      return {
        sourceDocumentNumber: rollNo,
        canonicalSourceData,
        sourceSnapshot: {
          recipientName: pickTrimmedString(buildStudentDisplayName(student), 160),
          recipientCode: pickTrimmedString(student.rollNo, 80),
          documentNumber: rollNo,
          courseTitle: pickTrimmedString(course.courseTitle, 200),
          instituteName,
          issuedDateLabel: "",
          extraSummary:
            documentType === "studentIdCard"
              ? { batchName: pickTrimmedString(batch.batch_name, 100) }
              : {},
        },
      };
    }

    // hallTicket
    const ticketQuery = HallTicketRepo.findOne({
      _id: sourceRecordId,
      instituteId,
    });
    if (typeof ticketQuery?.select === "function") {
      ticketQuery.select(
        "_id instituteId hallTicketNo status createdAt examDate reportingTime startTime endTime student_id course_id exam_id"
      );
    }
    if (typeof ticketQuery?.populate === "function") {
      ticketQuery
        .populate({
          path: "student_id",
          select:
            "_id instituteId firstName surname fatherName rollNo profileImage signature",
          match: { instituteId },
        })
        .populate({
          path: "course_id",
          select: "_id instituteId courseTitle",
          match: { instituteId },
        })
        .populate({
          path: "exam_id",
          select: "_id instituteId totalQuestions totalMarks marksPerQuestion",
          match: { instituteId },
        });
    }

    const ticket = await runQueryAsLean(ticketQuery);
    if (!ticket) {
      throw createHttpError(
        404,
        "Hall ticket record not found for this institute."
      );
    }
    assertTenantOwnedDocument(ticket, instituteId, "Hall ticket", 404);

    if (ticket.status === "Cancelled") {
      throw createHttpError(
        409,
        "Cannot create an issuance for a cancelled hall ticket."
      );
    }

    if (ticket.status !== "Active") {
      throw createHttpError(
        409,
        "Only Active hall tickets can be issued through Document Studio."
      );
    }

    const student =
      ticket.student_id && typeof ticket.student_id === "object"
        ? assertTenantOwnedDocument(
            ticket.student_id,
            instituteId,
            "Linked student",
            409
          )
        : null;
    if (!student) {
      throw createHttpError(
        409,
        "Hall ticket cannot be issued because the linked student record is missing."
      );
    }

    const course =
      ticket.course_id && typeof ticket.course_id === "object"
        ? assertTenantOwnedDocument(
            ticket.course_id,
            instituteId,
            "Linked course",
            409
          )
        : null;
    if (!course) {
      throw createHttpError(
        409,
        "Hall ticket cannot be issued because the linked course record is missing."
      );
    }

    const exam =
      ticket.exam_id && typeof ticket.exam_id === "object"
        ? assertTenantOwnedDocument(
            ticket.exam_id,
            instituteId,
            "Linked exam",
            409
          )
        : null;
    if (!exam) {
      throw createHttpError(
        409,
        "Hall ticket cannot be issued because the linked examination record is missing."
      );
    }

    const canonicalSourceData = buildCanonicalIssuanceSourceData({
      documentType,
      sourceRecord: {
        ...ticket,
        student_id: student,
        course_id: course,
        exam_id: exam,
      },
      instituteSettings: settings,
    });

    const hallTicketNo = pickTrimmedString(ticket.hallTicketNo, 120);

    return {
      sourceDocumentNumber: hallTicketNo,
      canonicalSourceData,
      sourceSnapshot: {
        recipientName: pickTrimmedString(buildStudentDisplayName(student), 160),
        recipientCode: pickTrimmedString(student.rollNo, 80),
        documentNumber: hallTicketNo,
        courseTitle: pickTrimmedString(course.courseTitle, 200),
        instituteName,
        issuedDateLabel: "",
        extraSummary: {},
      },
    };
  };

  const loadAuthoritativeIssuanceDesign = async ({
    instituteId,
    documentType,
    designId = null,
  } = {}) => {
    if (!validId(instituteId)) {
      throw createHttpError(400, "Valid instituteId is required.");
    }
    validateDocumentType(documentType);

    if (
      designId !== null &&
      designId !== undefined &&
      designId !== "" &&
      !validId(designId)
    ) {
      throw createHttpError(400, "Invalid documentDesignId.");
    }

    // Certificates use the existing CertificateDesign model.
    // All other document types continue using DocumentDesign.
    if (documentType === "certificate") {
      const certificateDesignQuery = CertificateDesignRepo.findOne({
        instituteId,
        status: "Active",
        isDefault: true,
        ...(designId ? { _id: designId } : {}),
      });

      if (typeof certificateDesignQuery?.select === "function") {
        certificateDesignQuery.select(
          "_id instituteId name description orientation canvas designConfiguration status isDefault version"
        );
      }

      const design = await runQueryAsLean(certificateDesignQuery);

      if (!design || typeof design !== "object" || Array.isArray(design)) {
        throw createHttpError(
          409,
          "No Active Default Certificate Design found for this institute."
        );
      }

      assertTenantOwnedDocument(
        design,
        instituteId,
        "Certificate design",
        404
      );

      if (design.status !== "Active" || design.isDefault !== true) {
        throw createHttpError(
          409,
          "Certificate issuance requires the Active Default Certificate Design."
        );
      }

      if (!Number.isInteger(design.version) || design.version < 1) {
        throw createHttpError(
          409,
          "Certificate design version must be a positive integer."
        );
      }

      if (!["portrait", "landscape"].includes(design.orientation)) {
        throw createHttpError(
          409,
          "Certificate design orientation must be portrait or landscape."
        );
      }

      const width = Number(design.canvas?.width);
      const height = Number(design.canvas?.height);

      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width < 100 ||
        width > 5000 ||
        height < 100 ||
        height > 5000
      ) {
        throw createHttpError(
          409,
          "Certificate design canvas dimensions must be between 100 and 5000."
        );
      }

      const configuration = design.designConfiguration;

      if (
        !configuration ||
        typeof configuration !== "object" ||
        Array.isArray(configuration) ||
        !configuration.fabric ||
        typeof configuration.fabric !== "object" ||
        Array.isArray(configuration.fabric) ||
        !Array.isArray(configuration.fabric.objects)
      ) {
        throw createHttpError(
          409,
          "The Active Default Certificate Design has no valid Fabric layout."
        );
      }

      for (const obj of configuration.fabric.objects) {
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
          throw createHttpError(
            409,
            "Certificate design contains an invalid Fabric object."
          );
        }
      }

      const resolvedDesignId = normalizeIdString(
        design._id || design.id || designId
      );

      if (!validId(resolvedDesignId)) {
        throw createHttpError(
          409,
          "Certificate design is missing a valid ID."
        );
      }

      // Match the shared fingerprint engine's normalized design contract.
      // The actual saved Fabric content is included, not just the version.
      const normalizedLayout = {
        fabric: configuration.fabric,
        backgroundColor: configuration.backgroundColor || "#ffffff",
      };

      const canonicalDesignData = {
        documentDesignId: resolvedDesignId,
        documentType: "certificate",
        version: design.version,
        status: design.status,
        isDefault: design.isDefault,
        orientation: design.orientation,
        canvas: {
          width: Math.round(width),
          height: Math.round(height),
        },
        layout: normalizedLayout,
      };

      const designSnapshot = {
        documentDesignId: resolvedDesignId,
        designSource: "certificateDesign",
        designNameSnapshot: pickTrimmedString(design.name, 150),
        designVersion: design.version,
        orientation: design.orientation,
        canvas: {
          width: Math.round(width),
          height: Math.round(height),
        },
        rendererVersion: "",
      };

      return {
        canonicalDesignData,
        designSnapshot,
        hasVisibleQrPlaceholder: hasVisibleQrPlaceholder(
          normalizedLayout
        ),
      };
    }

    const query = {
      instituteId,
      documentType,
      status: "Active",
      isDefault: true,
      ...(designId ? { _id: designId } : {}),
    };

    const designQuery = DocumentDesignRepo.findOne(query);
    if (typeof designQuery?.select === "function") {
      designQuery.select(
        "_id instituteId documentType name orientation canvas layout status isDefault version"
      );
    }

    const design = await runQueryAsLean(designQuery);
    if (!design || typeof design !== "object" || Array.isArray(design)) {
      throw createHttpError(
        409,
        `No Active Default document design found for "${documentType}".`
      );
    }

    assertTenantOwnedDocument(design, instituteId, "Document design", 404);

    if (design.documentType !== documentType) {
      throw createHttpError(
        409,
        `Document design type "${design.documentType}" does not match "${documentType}".`
      );
    }

    if (design.status !== "Active") {
      throw createHttpError(
        409,
        "Official document issuance requires an Active document design."
      );
    }

    if (design.isDefault !== true) {
      throw createHttpError(
        409,
        "Official document issuance requires the Active Default document design."
      );
    }

    if (!Number.isInteger(design.version) || design.version < 1) {
      throw createHttpError(
        409,
        "Document design version must be a positive integer."
      );
    }

    if (!["portrait", "landscape"].includes(design.orientation)) {
      throw createHttpError(
        409,
        "Document design orientation must be portrait or landscape."
      );
    }

    const width = Number(design.canvas?.width);
    const height = Number(design.canvas?.height);
    if (
      !design.canvas ||
      typeof design.canvas !== "object" ||
      Array.isArray(design.canvas) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 100 ||
      width > 5000 ||
      height < 100 ||
      height > 5000
    ) {
      throw createHttpError(
        409,
        "Document design canvas dimensions must be between 100 and 5000."
      );
    }

    if (
      !design.layout ||
      typeof design.layout !== "object" ||
      Array.isArray(design.layout) ||
      !design.layout.fabric ||
      typeof design.layout.fabric !== "object" ||
      Array.isArray(design.layout.fabric) ||
      !Array.isArray(design.layout.fabric.objects)
    ) {
      throw createHttpError(
        409,
        "The Active Default document design is missing a valid Fabric layout."
      );
    }

    for (const obj of design.layout.fabric.objects) {
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        throw createHttpError(
          409,
          "Document design layout contains an invalid Fabric object entry."
        );
      }
    }

    const resolvedDesignId = normalizeIdString(design._id || design.id || designId);
    if (!validId(resolvedDesignId)) {
      throw createHttpError(409, "Document design is missing a valid _id.");
    }

    const canonicalDesignData = {
      documentDesignId: resolvedDesignId,
      documentType: design.documentType,
      version: design.version,
      status: design.status,
      isDefault: design.isDefault,
      orientation: design.orientation,
      canvas: {
        width: Math.round(width),
        height: Math.round(height),
      },
      layout: design.layout,
    };

    const designSnapshot = {
      documentDesignId: resolvedDesignId,
      designSource: "documentDesign",
      designNameSnapshot: pickTrimmedString(design.name, 150),
      designVersion: design.version,
      orientation: design.orientation,
      canvas: {
        width: Math.round(width),
        height: Math.round(height),
      },
      rendererVersion: "",
    };

    return {
      canonicalDesignData,
      designSnapshot,
      hasVisibleQrPlaceholder: hasVisibleQrPlaceholder(design.layout),
    };
  };

  const prepareDocumentIssuanceFingerprint = async ({
    instituteId,
    documentType,
    sourceRecordId,
    designId = null,
  } = {}) => {
    if (!validId(instituteId)) {
      throw createHttpError(400, "Valid instituteId is required.");
    }
    validateDocumentType(documentType);
    if (!validId(sourceRecordId)) {
      throw createHttpError(400, "Valid sourceRecordId is required.");
    }

    const [sourceResult, designResult] = await Promise.all([
      loadAuthoritativeIssuanceSource({
        instituteId,
        documentType,
        sourceRecordId,
      }),
      loadAuthoritativeIssuanceDesign({
        instituteId,
        documentType,
        designId,
      }),
    ]);

    const fingerprint = computeDocumentContentFingerprint({
      documentType,
      sourceRecordId,
      sourceData: sourceResult.canonicalSourceData,
      designData: designResult.canonicalDesignData,
    });

    return {
      instituteId: normalizeIdString(instituteId),
      documentType,
      sourceModel: ISSUANCE_DOCUMENT_TYPE_TO_SOURCE_MODEL[documentType],
      sourceRecordId: fingerprint.sourceRecordId,
      sourceDocumentNumber: sourceResult.sourceDocumentNumber,
      sourceData: sourceResult.canonicalSourceData,
      designData: designResult.canonicalDesignData,
      sourceSnapshot: sourceResult.sourceSnapshot,
      designSnapshot: designResult.designSnapshot,
      hasVisibleQrPlaceholder: designResult.hasVisibleQrPlaceholder,
      fingerprintVersion: fingerprint.fingerprintVersion,
      contentFingerprint: fingerprint.contentFingerprint,
      sourceDataHash: fingerprint.sourceDataHash,
      designContentHash: fingerprint.designContentHash,
    };
  };

  return {
    loadAuthoritativeIssuanceSource,
    loadAuthoritativeIssuanceDesign,
    buildCanonicalIssuanceSourceData,
    prepareDocumentIssuanceFingerprint,
  };
};

const defaultContextService = createDocumentIssuanceContextService();

export const loadAuthoritativeIssuanceSource = (args) =>
  defaultContextService.loadAuthoritativeIssuanceSource(args);
export const loadAuthoritativeIssuanceDesign = (args) =>
  defaultContextService.loadAuthoritativeIssuanceDesign(args);
export const prepareDocumentIssuanceFingerprint = (args) =>
  defaultContextService.prepareDocumentIssuanceFingerprint(args);

export default defaultContextService;
