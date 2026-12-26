import mongoose from "mongoose";

import User from "../models/User.js";
import Student from "../models/Student.js";
import StudentAdmission from "../models/StudentAdmission.js";
import Course from "../models/Course.js";
import Payment from "../models/Payment.js";
import Attendance from "../models/Attendance.js";
import HallTicket from "../models/HallTicket.js";
import ExamResult from "../models/ExamResult.js";
import Assignment from "../models/Assignment.js";
import AssignmentSubmission from "../models/AssignmentSubmission.js";
import AlertNotice from "../models/AlertNotice.js";
import Notification from "../models/Notification.js";
import { listStudentLiveClassesService } from "../services/liveClass/liveClass.service.js";

const IST_TIME_ZONE = "Asia/Kolkata";
const IST_OFFSET = "+05:30";
const DEFAULT_MIN_ATTENDANCE = 75;

const getIndiaTodayBoundaries = (now = new Date()) => {
  const todayStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

  return {
    todayStr,
    todayUtcMidnight: new Date(`${todayStr}T00:00:00.000Z`),
    startOfToday: new Date(`${todayStr}T00:00:00.000${IST_OFFSET}`),
    endOfToday: new Date(`${todayStr}T23:59:59.999${IST_OFFSET}`),
  };
};

const formatIndiaTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleTimeString("en-IN", {
    timeZone: IST_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

const mapNotificationTypeToTone = (type) => {
  if (type === "exam_scheduled" || type === "exam_result") return "event";
  if (type === "payment_pending") return "important";
  return "info";
};

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

/**
 * POST /api/student-portal/admin/link-account
 *
 * Admin explicitly links a student login account to
 * the corresponding Student record.
 */
export const linkStudentAccount = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { userId, studentId } = req.body;

    if (
      !mongoose.isValidObjectId(userId) ||
      !mongoose.isValidObjectId(studentId)
    ) {
      return fail(res, 400, "Valid userId and studentId are required.");
    }

    const [user, student] = await Promise.all([
      User.findOne({ _id: userId, instituteId }),
      Student.findOne({ _id: studentId, instituteId }).select("_id rollNo firstName surname"),
    ]);

    if (!user) {
      return fail(res, 404, "User account not found.");
    }

    if (user.role !== "student") {
      return fail(res, 400, "Only student login accounts can be linked.");
    }

    if (!student) {
      return fail(res, 404, "Student record not found.");
    }

    if (
      user.studentRecord &&
      String(user.studentRecord) !== String(student._id)
    ) {
      return fail(
        res,
        409,
        "This account is already linked to another student record."
      );
    }

    const existingLink = await User.findOne({
      role: "student",
      studentRecord: student._id,
      instituteId,
      _id: { $ne: user._id },
    }).select("_id email");

    if (existingLink) {
      return fail(
        res,
        409,
        "This student record is already linked to another login account."
      );
    }

    user.studentRecord = student._id;
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Student account linked successfully.",
      data: {
        userId: String(user._id),
        studentId: String(student._id),
        rollNo: student.rollNo || "",
        studentName: [student.firstName, student.surname]
          .filter(Boolean)
          .join(" "),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/student-portal/dashboard
 *
 * Student ownership comes only from the authenticated
 * account's studentRecord field.
 */
export const getStudentDashboard = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    if (req.user?.role !== "student") {
      return fail(res, 403, "Student portal access only.");
    }

    if (!req.user.studentRecord) {
      return fail(
        res,
        409,
        "Your login account is not linked to a student record. Please contact your institute administrator."
      );
    }

    const student = await Student.findOne({ _id: req.user.studentRecord, instituteId })
      .select(
        "rollNo firstName surname fatherName motherName dob gender mobile alternateMobile email address pincode profileImage signature status"
      )
      .lean();

    if (!student) {
      return fail(
        res,
        404,
        "The student record linked to your account could not be found. Please contact your institute administrator."
      );
    }

    const studentId = student._id;
    const now = new Date();
    const { todayUtcMidnight, startOfToday, endOfToday } =
      getIndiaTodayBoundaries(now);

    const [
      admissions,
      attendanceCounts,
      upcomingTickets,
      upcomingExamCount,
      publishedResults,
      recentPaymentsDocs,
      paymentStatusAgg,
      activeAlertNotices,
      recentNotifications,
    ] = await Promise.all([
      StudentAdmission.find({ student_id: studentId, instituteId })
        .select("_id course_id batch_id status admission_date final_amount paid_amount")
        .populate({
          path: "course_id",
          select: "courseTitle courseType courseImage",
          match: { instituteId },
        })
        .populate({
          path: "batch_id",
          select: "batch_name status",
          match: { instituteId },
        })
        .sort({ admission_date: -1 })
        .lean(),

      Attendance.aggregate([
        { $match: { student_id: studentId, instituteId } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),

      HallTicket.find({
        student_id: studentId,
        instituteId,
        status: "Active",
        examDate: { $gte: todayUtcMidnight },
      })
        .populate({
          path: "course_id",
          select: "courseTitle",
          match: { instituteId },
        })
        .populate({
          path: "exam_id",
          select: "totalQuestions totalMarks",
          match: { instituteId },
        })
        .sort({ examDate: 1, startTime: 1 })
        .limit(5)
        .lean(),

      HallTicket.countDocuments({
        student_id: studentId,
        instituteId,
        status: "Active",
        examDate: { $gte: todayUtcMidnight },
      }),

      ExamResult.find({
        student_id: studentId,
        instituteId,
        resultStatus: "Published",
      })
        .populate({
          path: "course_id",
          select: "courseTitle",
          match: { instituteId },
        })
        .populate({
          path: "exam_id",
          select: "totalQuestions totalMarks",
          match: { instituteId },
        })
        .sort({ publishedAt: -1, updatedAt: -1 })
        .limit(5)
        .lean(),

      Payment.find({ student_id: studentId, instituteId })
        .select("_id receipt_no amount payment_date payment_mode status admission_id createdAt")
        .populate({
          path: "admission_id",
          select: "course_id",
          populate: {
            path: "course_id",
            select: "courseTitle",
            match: { instituteId },
          },
          match: { instituteId },
        })
        .sort({ payment_date: -1, createdAt: -1 })
        .limit(5)
        .lean(),

      Payment.aggregate([
        { $match: { student_id: studentId, instituteId } },
        {
          $group: {
            _id: "$status",
            total: { $sum: "$amount" },
          },
        },
      ]),

      AlertNotice.find({
        instituteId,
        status: "Active",
        audience: "all",
        startAt: { $lte: now },
        $or: [{ endAt: null }, { endAt: { $gte: now } }],
      })
        .sort({ startAt: -1, createdAt: -1 })
        .limit(5)
        .select("title image startAt endAt createdAt")
        .lean(),

      Notification.find({
        instituteId,
        recipient: req.user._id,
      })
        .sort({ createdAt: -1 })
        .limit(5)
        .select("title message type isRead link createdAt")
        .lean(),
    ]);

    const activeAdmissions = admissions.filter(
      (admission) => admission.status === "Active"
    );

    const activeCourseIds = [
      ...new Set(
        activeAdmissions
          .map((admission) => admission.course_id?._id || admission.course_id)
          .filter(Boolean)
          .map(String)
      ),
    ];

    const [assignmentCandidates, liveClassesResult] = await Promise.all([
      activeCourseIds.length
        ? Assignment.find({
            instituteId,
            course_id: { $in: activeCourseIds },
            status: "Published",
          })
            .select("_id title course_id subject_id batch_ids dueAt total_marks")
            .populate({
              path: "course_id",
              select: "courseTitle",
              match: { instituteId },
            })
            .populate({
              path: "subject_id",
              select: "subjectName",
              match: { instituteId },
            })
            .sort({ dueAt: 1 })
            .lean()
        : Promise.resolve([]),

      activeAdmissions.length
        ? listStudentLiveClassesService({
            instituteId,
            user: req.user,
            query: {
              dateFrom: startOfToday.toISOString(),
              dateTo: endOfToday.toISOString(),
              limit: 20,
            },
          }).catch((error) => {
            if (error?.code === "ACTIVE_ADMISSION_REQUIRED") {
              return { liveClasses: [] };
            }
            throw error;
          })
        : Promise.resolve({ liveClasses: [] }),
    ]);

    const eligibleAssignments = assignmentCandidates.filter((assignment) => {
      const assignmentCourseId = String(
        assignment.course_id?._id || assignment.course_id || ""
      );
      if (!assignmentCourseId) return false;

      return activeAdmissions.some((admission) => {
        const admissionCourseId = String(
          admission.course_id?._id || admission.course_id || ""
        );
        if (admissionCourseId !== assignmentCourseId) return false;

        const batchIds = Array.isArray(assignment.batch_ids)
          ? assignment.batch_ids
          : [];
        if (!batchIds.length) return true;

        const admissionBatchId = String(
          admission.batch_id?._id || admission.batch_id || ""
        );
        return batchIds.some(
          (batchId) => String(batchId?._id || batchId) === admissionBatchId
        );
      });
    });

    const assignmentTrackers = eligibleAssignments.length
      ? await AssignmentSubmission.find({
          instituteId,
          student_id: studentId,
          assignment_id: {
            $in: eligibleAssignments.map((assignment) => assignment._id),
          },
        })
          .select("assignment_id status lastSubmittedAt isLate")
          .lean()
      : [];

    const trackerMap = new Map(
      assignmentTrackers.map((tracker) => [
        String(tracker.assignment_id),
        tracker,
      ])
    );

    const pendingAssignments = eligibleAssignments
      .map((assignment) => {
        const tracker = trackerMap.get(String(assignment._id)) || null;
        const status = tracker?.status || "Pending";
        const submitted = status !== "Pending";

        return {
          id: String(assignment._id),
          title: assignment.title || "Untitled assignment",
          course: assignment.course_id?.courseTitle || "Course unavailable",
          subject: assignment.subject_id?.subjectName || "",
          dueAt: assignment.dueAt || null,
          submitted,
          status,
          isPastDue: assignment.dueAt ? now > new Date(assignment.dueAt) : false,
          totalMarks: Number(assignment.total_marks || 0),
        };
      })
      .filter((item) => !item.submitted);

    const attendance = {
      Present: 0,
      Absent: 0,
      Leave: 0,
      Late: 0,
    };

    for (const item of attendanceCounts) {
      if (Object.prototype.hasOwnProperty.call(attendance, item._id)) {
        attendance[item._id] = item.count;
      }
    }

    const attendanceTotal = Object.values(attendance).reduce(
      (sum, count) => sum + count,
      0
    );
    // Align with getMyAttendance: Late counts as attended; Leave does not.
    const attendedRecords = attendance.Present + attendance.Late;
    const attendancePercentage = attendanceTotal
      ? Math.round((attendedRecords / attendanceTotal) * 100)
      : 0;

    const paymentTotals = paymentStatusAgg.reduce(
      (acc, entry) => {
        if (entry._id === "Verified") acc.verifiedPayments = Number(entry.total || 0);
        if (entry._id === "Pending") acc.pendingPayments = Number(entry.total || 0);
        return acc;
      },
      { verifiedPayments: 0, pendingPayments: 0 }
    );

    const summary = admissions.reduce(
      (result, admission) => {
        const finalAmount = Number(admission.final_amount || 0);
        const paidAmount = Number(admission.paid_amount || 0);

        result.totalAdmissions += 1;
        result.totalFees += finalAmount;
        result.totalPaid += paidAmount;
        result.outstandingFees += Math.max(0, finalAmount - paidAmount);

        if (admission.status === "Active") {
          result.activeAdmissions += 1;
        }

        return result;
      },
      {
        totalAdmissions: 0,
        activeAdmissions: 0,
        totalFees: 0,
        totalPaid: 0,
        outstandingFees: 0,
        verifiedPayments: paymentTotals.verifiedPayments,
        pendingPayments: paymentTotals.pendingPayments,
        upcomingExamCount,
        pendingAssignmentsCount: pendingAssignments.length,
        attendanceTotal,
        attendancePercentage,
        minAttendance: DEFAULT_MIN_ATTENDANCE,
      }
    );

    for (const key of [
      "totalFees",
      "totalPaid",
      "outstandingFees",
      "verifiedPayments",
      "pendingPayments",
    ]) {
      summary[key] = Number(summary[key].toFixed(2));
    }

    const todaySchedule = (
      Array.isArray(liveClassesResult?.liveClasses)
        ? liveClassesResult.liveClasses
        : []
    ).map((liveClass) => ({
      id: liveClass.id,
      title: liveClass.title || "Scheduled class",
      subject:
        liveClass.subject?.name ||
        liveClass.title ||
        liveClass.course?.title ||
        "Class",
      course: liveClass.course?.title || "",
      batch: liveClass.batch?.name || "",
      faculty: liveClass.faculty?.name || "",
      room: liveClass.batch?.name || "",
      startTime: formatIndiaTime(liveClass.scheduledStartAt),
      endTime: formatIndiaTime(liveClass.scheduledEndAt),
      scheduledStartAt: liveClass.scheduledStartAt || null,
      scheduledEndAt: liveClass.scheduledEndAt || null,
      status: liveClass.status || "Scheduled",
      meetingPlatform: liveClass.meetingPlatform || "",
      canJoin: Boolean(liveClass.canJoin),
      source: "live_class",
    }));

    const announcements = [
      ...activeAlertNotices.map((notice) => ({
        id: `notice-${String(notice._id)}`,
        title: notice.title || "Notice",
        message: "",
        date: notice.startAt || notice.createdAt || null,
        endAt: notice.endAt || null,
        type: "important",
        image: notice.image || "",
        source: "alert_notice",
      })),
      ...recentNotifications.map((notification) => ({
        id: `notification-${String(notification._id)}`,
        title: notification.title || "Update",
        message: notification.message || "",
        date: notification.createdAt || null,
        endAt: null,
        type: mapNotificationTypeToTone(notification.type),
        isRead: Boolean(notification.isRead),
        link: notification.link || "",
        source: "notification",
      })),
    ]
      .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
      .slice(0, 6);

    return res.status(200).json({
      success: true,
      data: {
        student: {
          id: String(student._id),
          rollNo: student.rollNo || "",
          name: [student.firstName, student.surname]
            .filter(Boolean)
            .join(" "),
          firstName: student.firstName || "",
          surname: student.surname || "",
          fatherName: student.fatherName || "",
          motherName: student.motherName || "",
          dob: student.dob || null,
          gender: student.gender || "",
          mobile: student.mobile || "",
          alternateMobile: student.alternateMobile || "",
          email: student.email || "",
          address: student.address || "",
          pincode: student.pincode || "",
          profileImage: student.profileImage || "",
          status: student.status || "",
        },
        summary,
        attendance,
        admissions: admissions.map((admission) => ({
          id: String(admission._id),
          course: admission.course_id?.courseTitle || "Course unavailable",
          courseType: admission.course_id?.courseType || "",
          courseImage: admission.course_id?.courseImage || "",
          batch: admission.batch_id?.batch_name || "Batch unavailable",
          admissionDate: admission.admission_date || null,
          status: admission.status || "",
          finalAmount: Number(admission.final_amount || 0),
          paidAmount: Number(admission.paid_amount || 0),
          remainingAmount: Math.max(
            0,
            Number(admission.final_amount || 0) -
              Number(admission.paid_amount || 0)
          ),
        })),
        todaySchedule,
        upcomingExams: upcomingTickets.map((ticket) => ({
          id: String(ticket._id),
          hallTicketNo: ticket.hallTicketNo || "",
          examDate: ticket.examDate || null,
          startTime: ticket.startTime || "",
          endTime: ticket.endTime || "",
          reportingTime: ticket.reportingTime || "",
          course: ticket.course_id?.courseTitle || "Course unavailable",
          totalQuestions: ticket.exam_id?.totalQuestions ?? null,
          totalMarks: ticket.exam_id?.totalMarks ?? null,
        })),
        recentResults: publishedResults.map((result) => ({
          id: String(result._id),
          course: result.course_id?.courseTitle || "Course unavailable",
          totalQuestions: result.totalQuestions,
          totalMarks: result.totalMarks,
          obtainedMarks: result.obtainedMarks,
          percentage: result.percentage,
          grade: result.grade,
          passStatus: result.passStatus,
          publishedAt: result.publishedAt || null,
        })),
        assignments: pendingAssignments.slice(0, 10),
        recentPayments: recentPaymentsDocs.map((payment) => ({
          id: String(payment._id),
          receiptNo: payment.receipt_no || "",
          amount: Number(Number(payment.amount || 0).toFixed(2)),
          date: payment.payment_date || null,
          mode: payment.payment_mode || "",
          status: payment.status || "Pending",
          course:
            payment.admission_id?.course_id?.courseTitle ||
            "Course unavailable",
        })),
        announcements,
      },
    });
  } catch (error) {
    next(error);
  }
};



/**
 * POST /api/student-portal/admin/create-account
 *
 * Creates a student login account and links it to
 * the selected Student record in one operation.
 */

export const createStudentAccount = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { studentId, password } = req.body;

    if (!mongoose.isValidObjectId(studentId)) {
      return fail(res, 400, "A valid studentId is required.");
    }

    if (
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128
    ) {
      return fail(
        res,
        400,
        "Password must contain 12–128 characters."
      );
    }

    const student = await Student.findOne({ _id: studentId, instituteId }).select(
      "_id firstName surname email rollNo"
    );

    if (!student) {
      return fail(res, 404, "Student record not found.");
    }

    const normalizedEmail = String(student.email || "")
      .trim()
      .toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return fail(
        res,
        400,
        "This student has no valid email. Update the student record first."
      );
    }

    const [existingLink, existingUser] = await Promise.all([
      User.findOne({
        role: "student",
        studentRecord: student._id,
        instituteId,
      }).select("_id"),

      User.findOne({ email: normalizedEmail }).select("_id"),
    ]);

    if (existingLink) {
      return fail(
        res,
        409,
        "This student already has a login account. Use password reset instead."
      );
    }

    if (existingUser) {
      return fail(
        res,
        409,
        "This email already belongs to an account. Resolve the existing account before proceeding."
      );
    }

    const name = [student.firstName, student.surname]
      .filter(Boolean)
      .join(" ")
      .trim();

    const user = await User.create({
      instituteId,
      name,
      email: normalizedEmail,
      password,
      role: "student",
      status: "active",
      studentRecord: student._id,
      createdBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Student login created successfully.",
      data: {
        userId: String(user._id),
        studentId: String(student._id),
        name,
        email: normalizedEmail,
        role: user.role,
        status: user.status,
        initialPassword: password,
        showInitialPasswordOnce: true,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return fail(res, 409, "An account with this email already exists.");
    }

    next(error);
  }
};




export const getStudentLoginStatus = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { studentId } = req.params;

    if (!mongoose.isValidObjectId(studentId)) {
      return fail(res, 400, "Invalid student ID.");
    }

    const student = await Student.findOne({ _id: studentId, instituteId })
      .select("_id email")
      .lean();

    if (!student) {
      return fail(res, 404, "Student record not found.");
    }

    const account = await User.findOne({
      role: "student",
      studentRecord: student._id,
      instituteId,
    })
      .select("_id name email role status createdAt lastLoginAt")
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        hasLogin: Boolean(account),
        studentId: String(student._id),
        studentEmail: student.email || "",
        account: account
          ? {
              id: String(account._id),
              name: account.name,
              email: account.email,
              role: account.role,
              status: account.status,
              createdAt: account.createdAt,
              lastLoginAt: account.lastLoginAt,
            }
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const resetStudentLoginPassword = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { studentId } = req.params;
    const { password } = req.body;

    if (!mongoose.isValidObjectId(studentId)) {
      return fail(res, 400, "Invalid student ID.");
    }

    if (
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128
    ) {
      return fail(
        res,
        400,
        "Password must contain 12–128 characters."
      );
    }

    const student = await Student.findOne({ _id: studentId, instituteId })
      .select("_id")
      .lean();

    if (!student) {
      return fail(res, 404, "Student record not found.");
    }

    const account = await User.findOne({
      role: "student",
      studentRecord: student._id,
      instituteId,
    }).select("+refreshTokenHash");

    if (!account) {
      return fail(res, 404, "No login account exists for this student.");
    }

    account.password = password;
    account.refreshTokenHash = null;
    account.passwordResetTokenHash = null;
    account.passwordResetExpires = null;

    await account.save();

    return res.status(200).json({
      success: true,
      message: "Student password reset successfully.",
      data: {
        studentId: String(studentId),
        email: account.email,
        showPasswordOnce: true,
      },
    });
  } catch (error) {
    next(error);
  }
};



/**
 * GET /api/student-portal/courses
 *
 * Return only courses belonging to the authenticated student's
 * own admission records.
 */
export const getMyCourses = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    if (req.user?.role !== "student") {
      return fail(res, 403, "Student portal access only.");
    }

    if (!req.user.studentRecord) {
      return fail(
        res,
        409,
        "Your login account is not linked to a student record. Please contact your institute administrator."
      );
    }

    const student = await Student.findOne({ _id: req.user.studentRecord, instituteId })
      .select("_id")
      .lean();

    if (!student) {
      return fail(res, 404, "Linked student record not found.");
    }

    const admissions = await StudentAdmission.find({
      student_id: student._id,
      instituteId,
    })
      .populate({
        path: "course_id",
        select:
          "courseTitle courseType courseCategory courseImage previewVideo description syllabus eligibility duration durationUnit totalLectures subjects status",
        populate: {
          path: "subjects",
          select: "subjectName subjectCode description status",
          match: { instituteId },
        },
        match: { instituteId },
      })
      .populate({ path: "batch_id", select: "batch_name status", match: { instituteId } })
      .sort({ admission_date: -1 })
      .lean();

    const courses = admissions.map((admission) => {
      const course = admission.course_id;
      const batch = admission.batch_id;

      const finalAmount = Number(admission.final_amount || 0);
      const paidAmount = Number(admission.paid_amount || 0);
      const remainingAmount = Math.max(0, finalAmount - paidAmount);

      const paymentPercentage =
        finalAmount > 0
          ? Math.min(
              100,
              Math.round((paidAmount / finalAmount) * 100)
            )
          : 0;

      return {
        admissionId: String(admission._id),
        admissionDate: admission.admission_date || null,
        admissionStatus: admission.status || "Active",
        course: course
          ? {
              id: String(course._id),
              title: course.courseTitle || "Untitled course",
              type: course.courseType || "",
              category: course.courseCategory || "",
              image: course.courseImage || "",
              previewVideo: course.previewVideo || "",
              description: course.description || "",
              syllabus: course.syllabus || "",
              eligibility: course.eligibility || "",
              duration: course.duration ?? null,
              durationUnit: course.durationUnit || "",
              totalLectures: Number(course.totalLectures || 0),
              status: course.status || "",
              subjects: Array.isArray(course.subjects)
                ? course.subjects
                    .filter(Boolean)
                    .map((subject) => ({
                      id: String(subject._id),
                      name: subject.subjectName || "Subject",
                      code: subject.subjectCode || "",
                      description: subject.description || "",
                      status: subject.status || "",
                    }))
                : [],
            }
          : null,
        batch: batch
          ? {
              id: String(batch._id),
              name: batch.batch_name || "Batch",
              status: batch.status || "",
            }
          : null,
        fees: {
          total: finalAmount,
          paid: paidAmount,
          outstanding: remainingAmount,
          paymentPercentage,
        },
      };
    });

    return res.status(200).json({
      success: true,
      data: { courses },
    });
  } catch (error) {
    next(error);
  }
};



/**
 * GET /api/student-portal/recommended-courses
 *
 * Returns published courses that the authenticated student
 * is not already enrolled in.
 */
export const getRecommendedCourses = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    if (req.user?.role !== "student") {
      return fail(res, 403, "Student portal access only.");
    }

    const studentId = req.user.studentRecord;

    if (!studentId) {
      return fail(
        res,
        409,
        "Your account is not linked to a student record."
      );
    }

    const studentExists = await Student.exists({ _id: studentId, instituteId });

    if (!studentExists) {
      return fail(res, 404, "Linked student record not found.");
    }

    const admissions = await StudentAdmission.find({
      student_id: studentId,
      instituteId,
    })
      .select("course_id")
      .lean();

    const enrolledIds = admissions
      .map((admission) => admission.course_id)
      .filter(Boolean);

    const courses = await Course.find({
      instituteId,
      status: "Published",
      ...(enrolledIds.length
        ? { _id: { $nin: enrolledIds } }
        : {}),
    })
      .select(
        "courseTitle courseType courseCategory courseImage description syllabus eligibility duration durationUnit price mrp mrpVisible popular recommended displayOrder totalLectures subjects"
      )
      .populate({ path: "subjects", select: "subjectName subjectCode description status", match: { instituteId } })
      .sort({
        recommended: -1,
        popular: -1,
        displayOrder: 1,
        createdAt: -1,
      })
      .lean();

    return res.status(200).json({
      success: true,
      data: {
        courses: courses.map((course) => ({
          id: String(course._id),
          title: course.courseTitle || "Untitled course",
          type: course.courseType || "",
          category: course.courseCategory || "",
          image: course.courseImage || "",
          description: course.description || "",
          syllabus: course.syllabus || "",
          eligibility: course.eligibility || "",
          duration: course.duration ?? 0,
          durationUnit: course.durationUnit || "Months",
          price: Number(course.price || 0),
          mrp: Number(course.mrp || 0),
          mrpVisible: course.mrpVisible !== false,
          popular: Boolean(course.popular),
          recommended: Boolean(course.recommended),
          totalLectures: Number(course.totalLectures || 0),
          subjects: (course.subjects || []).map((subject) => ({
            id: String(subject._id),
            name: subject.subjectName || "Subject",
            code: subject.subjectCode || "",
            description: subject.description || "",
          })),
        })),
      },
    });
  } catch (error) {
    next(error);
  }
};




/**
 * GET /api/student-portal/attendance?month=YYYY-MM
 *
 * Returns attendance for the authenticated student's linked record only.
 */
export const getMyAttendance = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    if (req.user?.role !== "student") {
      return res.status(403).json({
        success: false,
        message: "Student portal access only.",
      });
    }

    const studentId = req.user.studentRecord;

    if (!studentId || !mongoose.isValidObjectId(studentId)) {
      return res.status(409).json({
        success: false,
        message:
          "Your login account is not linked to a student record. Please contact your institute administrator.",
      });
    }

    const studentExists = await Student.exists({ _id: studentId, instituteId });

    if (!studentExists) {
      return res.status(404).json({
        success: false,
        message: "The linked student record could not be found.",
      });
    }

    // Use the requested month, or the current month by default.
    const requestedMonth =
      typeof req.query.month === "string" ? req.query.month : "";

    const month = requestedMonth || new Date().toISOString().slice(0, 7);

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({
        success: false,
        message: "month must use YYYY-MM format.",
      });
    }

    const [yearNumber, monthNumber] = month.split("-").map(Number);
    const monthStart = new Date(
      Date.UTC(yearNumber, monthNumber - 1, 1)
    );
    const nextMonthStart = new Date(
      Date.UTC(yearNumber, monthNumber, 1)
    );

    if (
      monthStart.getUTCFullYear() !== yearNumber ||
      monthStart.getUTCMonth() !== monthNumber - 1
    ) {
      return res.status(400).json({
        success: false,
        message: "The requested month is invalid.",
      });
    }

    const studentObjectId = new mongoose.Types.ObjectId(
      String(studentId)
    );

    const [
      statusCounts,
      courseStats,
      monthRecords,
      recentRecords,
    ] = await Promise.all([
      Attendance.aggregate([
        { $match: { student_id: studentObjectId, instituteId } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),

      Attendance.aggregate([
        { $match: { student_id: studentObjectId, instituteId } },
        {
          $group: {
            _id: {
              courseId: "$course_id",
              status: "$status",
            },
            count: { $sum: 1 },
          },
        },
        {
          $lookup: {
            from: "courses",
            localField: "_id.courseId",
            foreignField: "_id",
            pipeline: [{ $match: { instituteId } }],
            as: "course",
          },
        },
        { $unwind: { path: "$course", preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: "$_id.courseId",
            courseName: {
              $first: {
                $ifNull: ["$course.courseTitle", "Course unavailable"],
              },
            },
            total: { $sum: "$count" },
            present: {
              $sum: {
                $cond: [
                  { $in: ["$_id.status", ["Present", "Late"]] },
                  "$count",
                  0,
                ],
              },
            },
            presentCount: {
              $sum: {
                $cond: [
                  { $eq: ["$_id.status", "Present"] },
                  "$count",
                  0,
                ],
              },
            },
            absent: {
              $sum: {
                $cond: [
                  { $eq: ["$_id.status", "Absent"] },
                  "$count",
                  0,
                ],
              },
            },
            leave: {
              $sum: {
                $cond: [
                  { $eq: ["$_id.status", "Leave"] },
                  "$count",
                  0,
                ],
              },
            },
            late: {
              $sum: {
                $cond: [
                  { $eq: ["$_id.status", "Late"] },
                  "$count",
                  0,
                ],
              },
            },
          },
        },
        { $sort: { courseName: 1 } },
      ]),

      Attendance.find({
        student_id: studentObjectId,
        instituteId,
        attendance_date: {
          $gte: monthStart,
          $lt: nextMonthStart,
        },
      })
        .populate({ path: "course_id", select: "courseTitle", match: { instituteId } })
        .populate({ path: "batch_id", select: "batch_name", match: { instituteId } })
        .sort({ attendance_date: 1 })
        .lean(),

      Attendance.find({ student_id: studentObjectId, instituteId })
        .populate({ path: "course_id", select: "courseTitle", match: { instituteId } })
        .populate({ path: "batch_id", select: "batch_name", match: { instituteId } })
        .sort({ attendance_date: -1, createdAt: -1 })
        .limit(10)
        .lean(),
    ]);

    const counts = {
      Present: 0,
      Absent: 0,
      Leave: 0,
      Late: 0,
    };

    for (const item of statusCounts) {
      if (Object.prototype.hasOwnProperty.call(counts, item._id)) {
        counts[item._id] = item.count;
      }
    }

    const totalRecords = Object.values(counts).reduce(
      (sum, count) => sum + count,
      0
    );

    // Late counts as attended. Leave is not counted as attended.
    const attendedRecords = counts.Present + counts.Late;
    const attendancePercentage = totalRecords
      ? Math.round((attendedRecords / totalRecords) * 100)
      : 0;

    const serializeRecord = (record) => ({
      id: String(record._id),
      date: record.attendance_date,
      status: record.status,
      remarks: record.remarks || "",
      course: record.course_id?.courseTitle || "Course unavailable",
      batch: record.batch_id?.batch_name || "Batch unavailable",
    });

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          totalRecords,
          attendedRecords,
          attendancePercentage,
          ...counts,
        },
        courseStats: courseStats.map((item) => ({
          courseId: String(item._id),
          course: item.courseName,
          total: item.total,
          present: item.presentCount,
          absent: item.absent,
          leave: item.leave,
          late: item.late,
          attended: item.present,
          percentage: item.total
            ? Math.round((item.present / item.total) * 100)
            : 0,
        })),
        calendar: {
          month,
          days: monthRecords.map(serializeRecord),
        },
        recentRecords: recentRecords.map(serializeRecord),
      },
    });
  } catch (error) {
    next(error);
  }
};





/**
 * GET /api/student-portal/fees
 *
 * Read-only fee overview and payment history for the authenticated
 * student's linked Student record.
 */
export const getMyFees = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    if (req.user?.role !== "student") {
      return fail(res, 403, "Student portal access only.");
    }

    const studentId = req.user.studentRecord;

    if (!studentId || !mongoose.isValidObjectId(studentId)) {
      return fail(
        res,
        409,
        "Your login account is not linked to a student record. Please contact your institute administrator."
      );
    }

    const studentExists = await Student.exists({ _id: studentId, instituteId });

    if (!studentExists) {
      return fail(res, 404, "Linked student record not found.");
    }

    const [admissions, payments] = await Promise.all([
      StudentAdmission.find({ student_id: studentId, instituteId })
        .populate({ path: "course_id", select: "courseTitle courseType", match: { instituteId } })
        .populate({ path: "batch_id", select: "batch_name", match: { instituteId } })
        .sort({ admission_date: -1 })
        .lean(),

      Payment.find({ student_id: studentId, instituteId })
        .populate({
          path: "admission_id",
          select: "course_id admission_date final_amount paid_amount status",
          populate: {
            path: "course_id",
            select: "courseTitle courseType",
            match: { instituteId },
          },
          match: { instituteId },
        })
        .sort({ payment_date: -1, createdAt: -1 })
        .limit(100)
        .lean(),
    ]);

    const feeAdmissions = admissions.map((admission) => {
      const total = Number(admission.final_amount || 0);
      const paid = Number(admission.paid_amount || 0);
      const outstanding = Math.max(0, total - paid);

      return {
        admissionId: String(admission._id),
        course: admission.course_id?.courseTitle || "Course unavailable",
        courseType: admission.course_id?.courseType || "",
        batch: admission.batch_id?.batch_name || "Batch unavailable",
        admissionDate: admission.admission_date || null,
        admissionStatus: admission.status || "",
        total: Number(total.toFixed(2)),
        paid: Number(paid.toFixed(2)),
        outstanding: Number(outstanding.toFixed(2)),
        paymentPercentage: total > 0
          ? Math.min(100, Math.round((paid / total) * 100))
          : 0,
      };
    });

    const paymentHistory = payments.map((payment) => ({
      id: String(payment._id),
      admissionId: payment.admission_id
        ? String(payment.admission_id._id)
        : "",
      course: payment.admission_id?.course_id?.courseTitle
        || "Course unavailable",
      amount: Number(Number(payment.amount || 0).toFixed(2)),
      date: payment.payment_date || null,
      mode: payment.payment_mode || "",
      receiptNo: payment.receipt_no || "",
      status: payment.status || "Pending",
      notes: payment.notes || "",
    }));

    const summary = feeAdmissions.reduce(
      (totals, admission) => {
        totals.totalFees += admission.total;
        totals.totalPaid += admission.paid;
        totals.outstanding += admission.outstanding;
        return totals;
      },
      {
        totalFees: 0,
        totalPaid: 0,
        outstanding: 0,
      }
    );

    for (const key of ["totalFees", "totalPaid", "outstanding"]) {
      summary[key] = Number(summary[key].toFixed(2));
    }

    const verifiedPayments = paymentHistory
      .filter((payment) => payment.status === "Verified")
      .reduce((sum, payment) => sum + payment.amount, 0);

    const pendingPayments = paymentHistory
      .filter((payment) => payment.status === "Pending")
      .reduce((sum, payment) => sum + payment.amount, 0);

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          ...summary,
          admissionCount: feeAdmissions.length,
          verifiedPayments: Number(verifiedPayments.toFixed(2)),
          pendingPayments: Number(pendingPayments.toFixed(2)),
        },
        admissions: feeAdmissions,
        payments: paymentHistory,
      },
    });
  } catch (error) {
    next(error);
  }
};
