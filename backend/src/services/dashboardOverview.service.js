import mongoose from "mongoose";

import Student from "../models/Student.js";
import StudentAdmission from "../models/StudentAdmission.js";
import Course from "../models/Course.js";
import Payment from "../models/Payment.js";
import Expense from "../models/Expense.js";
import Attendance from "../models/Attendance.js";
import Exam from "../models/Exam.js";
import ExamResult from "../models/ExamResult.js";
import HallTicket from "../models/HallTicket.js";
import Note from "../models/Note.js";
import Assignment from "../models/Assignment.js";
import LeaveRequest from "../models/LeaveRequest.js";
import SupportTicket from "../models/SupportTicket.js";
import PracticeTest from "../models/PracticeTest.js";
import PracticeAttempt from "../models/PracticeAttempt.js";
import Certificate from "../models/Certificate.js";
import LiveClass from "../models/LiveClass.js";
import User from "../models/User.js";
import Notification from "../models/Notification.js";

const IST_TIME_ZONE = "Asia/Kolkata";
const IST_OFFSET = "+05:30";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const PALETTE = [
  "#4338ca",
  "#7a5af8",
  "#2e90fa",
  "#f79009",
  "#12b76a",
  "#f04438",
  "#0e7090",
  "#c11574",
  "#98a2b3",
];

const money = (value) => Number((Number(value) || 0).toFixed(2));
const round1 = (value) => Math.round((Number(value) || 0) * 10) / 10;

const getIndiaDateString = (date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

const getIndiaDateBoundaries = (now = new Date()) => {
  const todayStr = getIndiaDateString(now);
  const [yearNum, monthNum, dayNum] = todayStr.split("-").map(Number);

  const monthStr = String(monthNum).padStart(2, "0");

  // Date-only fields (Attendance.attendance_date, HallTicket.examDate)
  // are stored at 00:00:00.000Z for the IST calendar date.
  const todayUtcMidnight = new Date(`${todayStr}T00:00:00.000Z`);

  // Real IST timestamps for DateTime fields.
  const startOfToday = new Date(`${todayStr}T00:00:00.000${IST_OFFSET}`);
  const endOfToday = new Date(`${todayStr}T23:59:59.999${IST_OFFSET}`);
  const startOfMonth = new Date(`${yearNum}-${monthStr}-01T00:00:00.000${IST_OFFSET}`);
  const startOfYear = new Date(`${yearNum}-01-01T00:00:00.000${IST_OFFSET}`);
  const nextYearStart = new Date(`${yearNum + 1}-01-01T00:00:00.000${IST_OFFSET}`);

  // Upcoming 7 days window (inclusive of today).
  const weekAhead = new Date(Date.UTC(yearNum, monthNum - 1, dayNum + 6));
  const weekAheadStr = weekAhead.toISOString().slice(0, 10);
  const endOfNext7Days = new Date(`${weekAheadStr}T23:59:59.999${IST_OFFSET}`);

  // Rolling past windows.
  const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * MS_PER_DAY);
  const thirtyDaysAgo = new Date(startOfToday.getTime() - 29 * MS_PER_DAY);

  return {
    now,
    year: yearNum,
    todayStr,
    todayUtcMidnight,
    startOfToday,
    endOfToday,
    startOfMonth,
    startOfYear,
    nextYearStart,
    endOfNext7Days,
    sevenDaysAgo,
    thirtyDaysAgo,
  };
};

const toObjectId = (value) => {
  if (!value || !mongoose.isValidObjectId(String(value))) {
    return null;
  }

  return new mongoose.Types.ObjectId(String(value));
};

const getStudentFullName = (student) => {
  if (!student) return "Student unavailable";
  return [student.firstName, student.surname].filter(Boolean).join(" ").trim() || "Unnamed student";
};

const calculateInclusiveDays = (fromDate, toDate) => {
  if (!fromDate || !toDate) return 0;
  const from = new Date(fromDate);
  const to = new Date(toDate);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 0;

  const startUtc = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const endUtc = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.max(1, Math.round((endUtc - startUtc) / MS_PER_DAY) + 1);
};

const buildIndiaDateTime = (dateValue, timeStr) => {
  if (!dateValue || typeof timeStr !== "string" || !/^\d{2}:\d{2}$/.test(timeStr)) {
    return null;
  }

  const dateObj = new Date(dateValue);
  if (Number.isNaN(dateObj.getTime())) return null;

  const dateStr = dateObj.toISOString().slice(0, 10);
  const combined = new Date(`${dateStr}T${timeStr}:00${IST_OFFSET}`);
  return Number.isNaN(combined.getTime()) ? null : combined;
};

const formatCurrencyShort = (amount) =>
  `₹${Math.trunc(Number(amount) || 0).toLocaleString("en-IN")}`;

export const buildDashboardOverview = async ({
  instituteId: rawInstituteId,
  userId = null,
  now = new Date(),
}) => {
  const instituteId = toObjectId(rawInstituteId);
  if (!instituteId) {
    const error = new Error("Valid institute context is required.");
    error.statusCode = 400;
    throw error;
  }

  const recipientId = toObjectId(userId);
  const dates = getIndiaDateBoundaries(now);

  const [
    unreadNotifications,
    feeStatusAgg,
    expenseAgg,
    studentsByCourseAgg,
    publishedCoursesList,
    attendanceAgg,
    examTotal,
    activeHallTicketGroups,
    inProgressExamCounts,
    resultCountsAgg,
    publishedResultStatsAgg,
    topResultDocs,
    practiceTestsCount,
    practiceAttemptStatsAgg,
    practiceWeekCount,
    practiceActiveLearners30d,
    practiceActiveLearners7d,
    ticketStatusAgg,
    recentTicketDocs,
    leaveStatusAgg,
    recentLeaveDocs,
    noteStatusAgg,
    assignmentStatusAgg,
    assignmentsDueThisWeek,
    certificateStatusAgg,
    certificatesIssuedThisMonth,
    pendingPaymentsCount,
    todaysClassDocs,
    staffUsers,
    recentAdmissionDocs,
    recentPaymentDocs,
    recentNoteDocs,
    recentAssignmentDocs,
    recentCertificateDocs,
  ] = await Promise.all([
    // 1. Unread notifications for logged-in admin
    recipientId
      ? Notification.countDocuments({
          instituteId,
          recipient: recipientId,
          isRead: false,
        })
      : Promise.resolve(0),

    // 2. Admission fee payment status (non-dropped admissions)
    StudentAdmission.aggregate([
      {
        $match: {
          instituteId,
          status: { $ne: "Dropped" },
        },
      },
      {
        $project: {
          finalAmount: { $max: [0, { $ifNull: ["$final_amount", 0] }] },
          paidAmount: { $max: [0, { $ifNull: ["$paid_amount", 0] }] },
        },
      },
      {
        $project: {
          bucket: {
            $cond: [
              { $gte: ["$paidAmount", "$finalAmount"] },
              "fullyPaid",
              {
                $cond: [{ $gt: ["$paidAmount", 0] }, "partiallyPaid", "notPaid"],
              },
            ],
          },
        },
      },
      {
        $group: {
          _id: "$bucket",
          count: { $sum: 1 },
        },
      },
    ]),

    // 3. Paid expenses by category (current IST year)
    Expense.aggregate([
      {
        $match: {
          instituteId,
          status: "Paid",
          expenseDate: {
            $gte: dates.startOfYear,
            $lt: dates.nextYearStart,
          },
        },
      },
      {
        $group: {
          _id: "$category",
          total: { $sum: "$amount" },
        },
      },
      {
        $sort: { total: -1 },
      },
    ]),

    // 4. Active distinct students enrolled per course
    StudentAdmission.aggregate([
      {
        $match: {
          instituteId,
          status: "Active",
        },
      },
      {
        $group: {
          _id: { course_id: "$course_id", student_id: "$student_id" },
        },
      },
      {
        $group: {
          _id: "$_id.course_id",
          students: { $sum: 1 },
        },
      },
      {
        $lookup: {
          from: Course.collection.name,
          localField: "_id",
          foreignField: "_id",
          as: "course",
        },
      },
      {
        $unwind: "$course",
      },
      {
        $match: {
          "course.instituteId": instituteId,
        },
      },
      {
        $project: {
          _id: 1,
          name: "$course.courseTitle",
          students: 1,
        },
      },
      {
        $sort: { students: -1, name: 1 },
      },
    ]),

    // 5. Published courses (to include zero-enrollment courses cleanly)
    Course.find({
      instituteId,
      status: "Published",
    })
      .select("_id courseTitle")
      .sort({ displayOrder: 1, courseTitle: 1 })
      .limit(8)
      .lean(),

    // 6. Today's attendance (deduplicated per student for today's IST date)
    Attendance.aggregate([
      {
        $match: {
          instituteId,
          attendance_date: dates.todayUtcMidnight,
        },
      },
      {
        $sort: { updatedAt: -1, _id: -1 },
      },
      {
        $group: {
          _id: "$student_id",
          status: { $first: "$status" },
        },
      },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
    ]),

    // 7. Total exams
    Exam.countDocuments({ instituteId }),

    // 8. Active hall ticket schedules for today & upcoming IST dates
    HallTicket.aggregate([
      {
        $match: {
          instituteId,
          status: "Active",
          examDate: { $gte: dates.todayUtcMidnight },
        },
      },
      {
        $group: {
          _id: {
            exam_id: "$exam_id",
            course_id: "$course_id",
            examDate: "$examDate",
            startTime: "$startTime",
            endTime: "$endTime",
          },
          students: { $addToSet: "$student_id" },
        },
      },
      {
        $lookup: {
          from: Course.collection.name,
          localField: "_id.course_id",
          foreignField: "_id",
          as: "course",
        },
      },
      {
        $unwind: {
          path: "$course",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $match: {
          $or: [
            { "course.instituteId": instituteId },
            { course: { $exists: false } },
            { course: null },
          ],
        },
      },
      {
        $project: {
          exam_id: "$_id.exam_id",
          course_id: "$_id.course_id",
          courseTitle: "$course.courseTitle",
          examDate: "$_id.examDate",
          startTime: "$_id.startTime",
          endTime: "$_id.endTime",
          scheduledStudents: { $size: "$students" },
        },
      },
      {
        $sort: { examDate: 1, startTime: 1 },
      },
      {
        $limit: 20,
      },
    ]),

    // 9. Currently in-progress exam attempts
    ExamResult.aggregate([
      {
        $match: {
          instituteId,
          attemptStatus: "InProgress",
          $or: [
            { expiresAt: null },
            { expiresAt: { $gt: dates.now } },
          ],
        },
      },
      {
        $group: {
          _id: "$exam_id",
          count: { $sum: 1 },
        },
      },
    ]),

    // 10. ExamResult counts by resultStatus & attemptStatus (read-only)
    ExamResult.aggregate([
      {
        $match: { instituteId },
      },
      {
        $group: {
          _id: {
            resultStatus: "$resultStatus",
            attemptStatus: "$attemptStatus",
          },
          count: { $sum: 1 },
        },
      },
    ]),

    // 11. Published submitted result performance (read-only)
    ExamResult.aggregate([
      {
        $match: {
          instituteId,
          resultStatus: "Published",
          attemptStatus: "Submitted",
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          passed: {
            $sum: {
              $cond: [{ $eq: ["$passStatus", "Pass"] }, 1, 0],
            },
          },
          avgPercentage: { $avg: "$percentage" },
          avgMarks: { $avg: "$obtainedMarks" },
        },
      },
    ]),

    // 12. Top performers from published submitted results (read-only)
    ExamResult.find({
      instituteId,
      resultStatus: "Published",
      attemptStatus: "Submitted",
    })
      .select("student_id course_id percentage obtainedMarks totalMarks grade publishedAt")
      .sort({ percentage: -1, obtainedMarks: -1, publishedAt: -1 })
      .limit(3)
      .populate({
        path: "student_id",
        select: "firstName surname",
        match: { instituteId },
      })
      .populate({
        path: "course_id",
        select: "courseTitle",
        match: { instituteId },
      })
      .lean(),

    // 13. Published practice tests
    PracticeTest.countDocuments({
      instituteId,
      status: "Published",
    }),

    // 14. Completed practice attempts stats
    PracticeAttempt.aggregate([
      {
        $match: {
          instituteId,
          status: { $in: ["Submitted", "Timed Out"] },
        },
      },
      {
        $group: {
          _id: null,
          completedAttempts: { $sum: 1 },
          avgScore: { $avg: "$percentage" },
        },
      },
    ]),

    // 15. Practice sessions started in last 7 days (IST)
    PracticeAttempt.countDocuments({
      instituteId,
      startedAt: { $gte: dates.sevenDaysAgo },
    }),

    // 16. Distinct active practice learners in last 30 days (IST)
    PracticeAttempt.distinct("student_id", {
      instituteId,
      startedAt: { $gte: dates.thirtyDaysAgo },
    }),

    // 17. Distinct active practice learners in last 7 days (IST)
    PracticeAttempt.distinct("student_id", {
      instituteId,
      startedAt: { $gte: dates.sevenDaysAgo },
    }),

    // 18. Support ticket status counts
    SupportTicket.aggregate([
      { $match: { instituteId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),

    // 19. Recent support tickets
    SupportTicket.find({ instituteId })
      .select("ticketNumber title priority status category student_id createdAt")
      .sort({ createdAt: -1 })
      .limit(5)
      .populate({
        path: "student_id",
        select: "firstName surname",
        match: { instituteId },
      })
      .lean(),

    // 20. Leave request status counts
    LeaveRequest.aggregate([
      { $match: { instituteId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),

    // 21. Recent leave requests
    LeaveRequest.find({ instituteId })
      .select("student_id leave_type from_date to_date status createdAt")
      .sort({ createdAt: -1 })
      .limit(5)
      .populate({
        path: "student_id",
        select: "firstName surname",
        match: { instituteId },
      })
      .lean(),

    // 22. Notes status counts
    Note.aggregate([
      { $match: { instituteId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),

    // 23. Assignment status counts
    Assignment.aggregate([
      { $match: { instituteId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),

    // 24. Published assignments due within the next 7 days (IST)
    Assignment.countDocuments({
      instituteId,
      status: "Published",
      dueAt: {
        $gte: dates.startOfToday,
        $lte: dates.endOfNext7Days,
      },
    }),

    // 25. Certificate status counts
    Certificate.aggregate([
      { $match: { instituteId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),

    // 26. Certificates issued this month (non-revoked)
    Certificate.countDocuments({
      instituteId,
      status: { $ne: "Revoked" },
      issueDate: { $gte: dates.startOfMonth },
    }),

    // 27. Payments awaiting verification
    Payment.countDocuments({
      instituteId,
      status: "Pending",
    }),

    // 28. Today's Live Classes (IST day overlap; meetingUrl excluded by select: false)
    LiveClass.find({
      instituteId,
      status: { $in: ["Scheduled", "Live", "Completed"] },
      scheduledStartAt: { $lte: dates.endOfToday },
      scheduledEndAt: { $gte: dates.startOfToday },
    })
      .select("title course_id batch_id facultyId scheduledStartAt scheduledEndAt status meetingPlatform")
      .sort({ scheduledStartAt: 1 })
      .limit(10)
      .populate({
        path: "course_id",
        select: "courseTitle",
        match: { instituteId },
      })
      .populate({
        path: "batch_id",
        select: "batch_name",
        match: { instituteId },
      })
      .populate({
        path: "facultyId",
        select: "name",
        match: { instituteId },
      })
      .lean(),

    // 29. Staff & admin accounts (excludes students; no sensitive fields)
    User.find({
      instituteId,
      role: { $in: ["admin", "staff", "website_editor"] },
    })
      .select("_id role assignedRole status")
      .populate({
        path: "assignedRole",
        select: "label name isActive",
        match: { instituteId },
      })
      .lean(),

    // 30-34. Recent activity sources (read-only chronological feed)
    StudentAdmission.find({ instituteId })
      .select("student_id course_id admission_date createdAt")
      .sort({ createdAt: -1 })
      .limit(3)
      .populate({
        path: "student_id",
        select: "firstName surname",
        match: { instituteId },
      })
      .populate({
        path: "course_id",
        select: "courseTitle",
        match: { instituteId },
      })
      .lean(),

    Payment.find({
      instituteId,
      status: "Verified",
    })
      .select("student_id amount payment_date createdAt")
      .sort({ payment_date: -1, createdAt: -1 })
      .limit(3)
      .populate({
        path: "student_id",
        select: "firstName surname",
        match: { instituteId },
      })
      .lean(),

    Note.find({
      instituteId,
      status: "Published",
    })
      .select("title publishedAt createdAt")
      .sort({ publishedAt: -1, createdAt: -1 })
      .limit(3)
      .lean(),

    Assignment.find({ instituteId })
      .select("title status createdAt")
      .sort({ createdAt: -1 })
      .limit(3)
      .lean(),

    Certificate.find({
      instituteId,
      status: { $ne: "Revoked" },
    })
      .select("certificateNo courseNameSnapshot issueDate createdAt")
      .sort({ issueDate: -1, createdAt: -1 })
      .limit(3)
      .lean(),
  ]);

  // Helper to read aggregate status counts safely
  const mapCounts = (rows = []) =>
    rows.reduce((acc, row) => {
      if (row?._id !== null && row?._id !== undefined) {
        acc[String(row._id)] = Number(row.count) || 0;
      }
      return acc;
    }, {});

  // Fee status breakdown
  const feeBuckets = mapCounts(feeStatusAgg);
  const fullyPaid = feeBuckets.fullyPaid || 0;
  const partiallyPaid = feeBuckets.partiallyPaid || 0;
  const notPaid = feeBuckets.notPaid || 0;
  const outstandingAdmissions = partiallyPaid + notPaid;

  const feeStatus = {
    total: fullyPaid + partiallyPaid + notPaid,
    fullyPaid,
    partiallyPaid,
    notPaid,
    items: [
      { label: "Fully paid", value: fullyPaid, color: "#12b76a" },
      { label: "Partially paid", value: partiallyPaid, color: "#f79009" },
      { label: "Not paid", value: notPaid, color: "#f04438" },
    ],
  };

  // Expenses by category
  const expenseBreakdown = expenseAgg.map((row, index) => ({
    label: row._id || "Other",
    value: money(row.total),
    color: PALETTE[index % PALETTE.length],
  }));
  const expenseTotal = money(
    expenseBreakdown.reduce((sum, item) => sum + item.value, 0)
  );

  // Students by course (enrolled courses + published zero-enrollment courses up to 8)
  const courseCountsMap = new Map();
  const studentsByCourse = [];
  for (const row of studentsByCourseAgg) {
    const id = String(row._id);
    courseCountsMap.set(id, row.students);
    studentsByCourse.push({
      id,
      name: row.name || "Untitled course",
      students: Number(row.students) || 0,
    });
  }
  for (const course of publishedCoursesList) {
    if (studentsByCourse.length >= 8) break;
    const id = String(course._id);
    if (!courseCountsMap.has(id)) {
      studentsByCourse.push({
        id,
        name: course.courseTitle || "Untitled course",
        students: 0,
      });
    }
  }
  const displayedCourses = studentsByCourse.slice(0, 8);

  // Today's attendance
  const attendanceMap = mapCounts(attendanceAgg);
  const present = attendanceMap.Present || 0;
  const absent = attendanceMap.Absent || 0;
  const late = attendanceMap.Late || 0;
  const leave = attendanceMap.Leave || 0;
  const attendanceTotal = present + absent + late + leave;
  const attendancePercent =
    attendanceTotal > 0 ? Math.round((present / attendanceTotal) * 100) : 0;

  const attendance = {
    date: dates.todayStr,
    present,
    absent,
    late,
    leave,
    total: attendanceTotal,
    percent: attendancePercent,
  };

  // Live & upcoming exams (derived strictly from Active HallTicket schedules + InProgress attempts)
  const inProgressByExam = new Map(
    inProgressExamCounts.map((row) => [String(row._id), Number(row.count) || 0])
  );

  const examSchedule = activeHallTicketGroups
    .map((group) => {
      const startsAt = buildIndiaDateTime(group.examDate, group.startTime);
      const endsAt = buildIndiaDateTime(group.examDate, group.endTime);
      if (!startsAt || !endsAt) return null;

      // Skip sessions that have already ended today.
      if (endsAt.getTime() < dates.now.getTime()) return null;

      const isLive =
        dates.now.getTime() >= startsAt.getTime() &&
        dates.now.getTime() <= endsAt.getTime();
      const examId = String(group.exam_id);

      return {
        id: `${examId}-${group.examDate.toISOString().slice(0, 10)}-${group.startTime}`,
        examId,
        courseTitle: group.courseTitle || "Scheduled Exam",
        examDate: group.examDate.toISOString().slice(0, 10),
        startTime: group.startTime,
        endTime: group.endTime,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        scheduledStudents: Number(group.scheduledStudents) || 0,
        inProgressStudents: inProgressByExam.get(examId) || 0,
        live: isLive,
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (a.live !== b.live) return a.live ? -1 : 1;
      return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
    })
    .slice(0, 5);

  const liveExamCount = examSchedule.filter((item) => item.live).length;
  const totalInProgressAttempts = inProgressExamCounts.reduce(
    (sum, row) => sum + (Number(row.count) || 0),
    0
  );

  // Results summary (strictly read-only)
  let draftAll = 0;
  let awaitingPublication = 0;
  let publishedAll = 0;
  for (const row of resultCountsAgg) {
    const count = Number(row.count) || 0;
    const resultStatus = row?._id?.resultStatus;
    const attemptStatus = row?._id?.attemptStatus;

    if (resultStatus === "Published") {
      publishedAll += count;
    } else if (resultStatus === "Draft") {
      draftAll += count;
      if (attemptStatus === "Submitted") {
        awaitingPublication += count;
      }
    }
  }

  const pubStats = publishedResultStatsAgg[0] || {
    total: 0,
    passed: 0,
    avgPercentage: 0,
    avgMarks: 0,
  };
  const publishedSubmitted = Number(pubStats.total) || 0;
  const passedCount = Number(pubStats.passed) || 0;
  const passPercent =
    publishedSubmitted > 0
      ? Math.round((passedCount / publishedSubmitted) * 100)
      : 0;

  const results = {
    published: publishedSubmitted,
    publishedTotal: publishedAll,
    draft: draftAll,
    awaitingPublication,
    passPercent,
    averagePercentage: publishedSubmitted > 0 ? round1(pubStats.avgPercentage) : 0,
    averageMarks: publishedSubmitted > 0 ? round1(pubStats.avgMarks) : 0,
  };

  const topPerformers = topResultDocs.map((doc) => ({
    id: String(doc._id),
    name: getStudentFullName(doc.student_id),
    course: doc.course_id?.courseTitle || "Course unavailable",
    score: round1(doc.percentage),
    obtainedMarks: round1(doc.obtainedMarks),
    totalMarks: round1(doc.totalMarks),
    grade: doc.grade || "",
  }));

  // Practice zone
  const practiceAgg = practiceAttemptStatsAgg[0] || {
    completedAttempts: 0,
    avgScore: 0,
  };
  const completedAttempts = Number(practiceAgg.completedAttempts) || 0;
  const practice = {
    availableTests: practiceTestsCount,
    completedAttempts,
    sessionsThisWeek: practiceWeekCount,
    activeLearners: practiceActiveLearners30d.length,
    activeLearnersThisWeek: practiceActiveLearners7d.length,
    avgScore: completedAttempts > 0 ? round1(practiceAgg.avgScore) : 0,
  };

  // Help desk
  const ticketMap = mapCounts(ticketStatusAgg);
  const helpDesk = {
    open: ticketMap.Open || 0,
    progress: ticketMap["In Progress"] || 0,
    resolved: ticketMap.Resolved || 0,
    closed: ticketMap.Closed || 0,
    total:
      (ticketMap.Open || 0) +
      (ticketMap["In Progress"] || 0) +
      (ticketMap.Resolved || 0) +
      (ticketMap.Closed || 0),
  };

  const recentTickets = recentTicketDocs.map((ticket) => ({
    id: String(ticket._id),
    ticketNumber: ticket.ticketNumber || "",
    title: ticket.title || "Untitled ticket",
    by: ticket.student_id ? getStudentFullName(ticket.student_id) : "Student unavailable",
    priority: ticket.priority || "Medium",
    status: ticket.status || "Open",
    category: ticket.category || "",
    createdAt: ticket.createdAt,
  }));

  // Leave requests
  const leaveMap = mapCounts(leaveStatusAgg);
  const leaveSummary = {
    pending: leaveMap.Pending || 0,
    approved: leaveMap.Approved || 0,
    rejected: leaveMap.Rejected || 0,
    cancelled: leaveMap.Cancelled || 0,
    total:
      (leaveMap.Pending || 0) +
      (leaveMap.Approved || 0) +
      (leaveMap.Rejected || 0) +
      (leaveMap.Cancelled || 0),
  };

  const recentLeaves = recentLeaveDocs.map((leaveItem) => ({
    id: String(leaveItem._id),
    name: leaveItem.student_id
      ? getStudentFullName(leaveItem.student_id)
      : "Student unavailable",
    type: leaveItem.leave_type || "Leave",
    fromDate: leaveItem.from_date,
    toDate: leaveItem.to_date,
    days: calculateInclusiveDays(leaveItem.from_date, leaveItem.to_date),
    status: leaveItem.status || "Pending",
    createdAt: leaveItem.createdAt,
  }));

  // Notes & assignments & certificates
  const noteMap = mapCounts(noteStatusAgg);
  const notesSummary = {
    published: noteMap.Published || 0,
    draft: noteMap.Draft || 0,
    total: (noteMap.Published || 0) + (noteMap.Draft || 0),
  };

  const assignmentMap = mapCounts(assignmentStatusAgg);
  const assignmentsSummary = {
    published: assignmentMap.Published || 0,
    draft: assignmentMap.Draft || 0,
    archived: assignmentMap.Archived || 0,
    total:
      (assignmentMap.Published || 0) +
      (assignmentMap.Draft || 0) +
      (assignmentMap.Archived || 0),
    dueThisWeek: assignmentsDueThisWeek,
  };

  const certMap = mapCounts(certificateStatusAgg);
  const certificateStats = {
    generated: certMap.Generated || 0,
    shared: certMap.Shared || 0,
    revoked: certMap.Revoked || 0,
    activeTotal: (certMap.Generated || 0) + (certMap.Shared || 0),
    total:
      (certMap.Generated || 0) +
      (certMap.Shared || 0) +
      (certMap.Revoked || 0),
    issuedThisMonth: certificatesIssuedThisMonth,
  };

  // Staff & roles (active team members grouped by role; students excluded)
  const roleCountMap = new Map();
  let activeStaffTotal = 0;
  let suspendedStaffTotal = 0;

  for (const member of staffUsers) {
    if (member.status !== "active") {
      suspendedStaffTotal += 1;
      continue;
    }

    activeStaffTotal += 1;

    let label = "Unassigned staff";
    if (member.role === "admin") {
      label = "Admins";
    } else if (member.role === "website_editor") {
      label = "Website editors";
    } else if (member.assignedRole?.label) {
      label = member.assignedRole.label;
    }

    roleCountMap.set(label, (roleCountMap.get(label) || 0) + 1);
  }

  const staffRoles = Array.from(roleCountMap.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([role, count], index) => ({
      role,
      count,
      color: PALETTE[index % PALETTE.length],
    }));

  // Today's live classes (no meetingUrl exposed)
  const todaysClasses = todaysClassDocs.map((item) => ({
    id: String(item._id),
    title: item.title || "Live Class",
    courseName: item.course_id?.courseTitle || "",
    batchName: item.batch_id?.batch_name || "",
    facultyName: item.facultyId?.name || "",
    scheduledStartAt: item.scheduledStartAt,
    scheduledEndAt: item.scheduledEndAt,
    status: item.status || "Scheduled",
    meetingPlatform: item.meetingPlatform || "",
  }));

  // Needs your attention (all real database counts)
  const attention = [
    {
      id: "pending-leaves",
      label: "Leave requests waiting",
      count: leaveSummary.pending,
      path: "/admin/leave-requests",
      tone: "amber",
    },
    {
      id: "open-tickets",
      label: "Open help desk tickets",
      count: helpDesk.open,
      path: "/admin/support",
      tone: "red",
    },
    {
      id: "draft-results",
      label: "Results awaiting publication",
      count: awaitingPublication,
      path: "/admin/exams/update-marks",
      tone: "purple",
    },
    {
      id: "draft-notes",
      label: "Draft notes not published",
      count: notesSummary.draft,
      path: "/admin/notes",
      tone: "blue",
    },
    {
      id: "pending-fee-admissions",
      label: "Admissions with pending fees",
      count: outstandingAdmissions,
      path: "/admin/reports/pending-fees",
      tone: "red",
    },
    {
      id: "pending-payments",
      label: "Payments awaiting verification",
      count: pendingPaymentsCount,
      path: "/admin/payments",
      tone: "amber",
    },
  ];

  // Read-only chronological activity feed from reliable institute records
  const activity = [
    ...recentAdmissionDocs.map((item) => ({
      id: `admission-${item._id}`,
      source: "admission",
      tone: "green",
      text: `Admission added - ${getStudentFullName(item.student_id)}${
        item.course_id?.courseTitle ? ` (${item.course_id.courseTitle})` : ""
      }`,
      timestamp: item.createdAt || item.admission_date,
      path: `/admin/admissions/${item._id}`,
    })),
    ...recentPaymentDocs.map((item) => ({
      id: `payment-${item._id}`,
      source: "payment",
      tone: "purple",
      text: `Verified fee ${formatCurrencyShort(item.amount)} - ${getStudentFullName(item.student_id)}`,
      timestamp: item.payment_date || item.createdAt,
      path: `/admin/payments/${item._id}`,
    })),
    ...recentNoteDocs.map((item) => ({
      id: `note-${item._id}`,
      source: "note",
      tone: "amber",
      text: `Note published - ${item.title || "Untitled note"}`,
      timestamp: item.publishedAt || item.createdAt,
      path: "/admin/notes",
    })),
    ...recentAssignmentDocs.map((item) => ({
      id: `assignment-${item._id}`,
      source: "assignment",
      tone: "red",
      text: `Assignment ${item.status === "Published" ? "published" : "created"} - ${
        item.title || "Untitled assignment"
      }`,
      timestamp: item.createdAt,
      path: "/admin/assignments",
    })),
    ...recentCertificateDocs.map((item) => ({
      id: `certificate-${item._id}`,
      source: "certificate",
      tone: "blue",
      text: `Certificate issued - ${item.courseNameSnapshot || "Course"}${
        item.certificateNo ? ` (${item.certificateNo})` : ""
      }`,
      timestamp: item.issueDate || item.createdAt,
      path: "/admin/certificates",
    })),
  ]
    .filter((entry) => entry.timestamp)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 8);

  return {
    timezone: IST_TIME_ZONE,
    generatedAt: dates.now.toISOString(),
    year: dates.year,
    notifications: {
      unreadCount: unreadNotifications,
    },
    moduleCounts: {
      results: {
        published: results.published,
        draft: results.draft,
        awaitingPublication: results.awaitingPublication,
      },
      notes: notesSummary,
      assignments: assignmentsSummary,
      leaves: leaveSummary,
      helpDesk,
      practice,
      exams: {
        total: examTotal,
        liveCount: liveExamCount,
        upcomingCount: examSchedule.filter((item) => !item.live).length,
        inProgressAttempts: totalInProgressAttempts,
      },
      certificates: certificateStats,
      staff: {
        active: activeStaffTotal,
        suspended: suspendedStaffTotal,
        roleCount: staffRoles.length,
      },
    },
    attention,
    feeStatus,
    expenseBreakdown,
    expenseTotal,
    studentsByCourse: displayedCourses,
    attendance,
    results,
    topPerformers,
    practice,
    helpDesk,
    recentTickets,
    leaveSummary,
    recentLeaves,
    staffRoles,
    staffSummary: {
      active: activeStaffTotal,
      suspended: suspendedStaffTotal,
      roleCount: staffRoles.length,
    },
    todaysClasses,
    examSchedule,
    certificateStats,
    activity,
  };
};
