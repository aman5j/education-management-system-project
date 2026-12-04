
import dotenv from "dotenv";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

dotenv.config();
mongoose.set("autoIndex", false);

const TARGET_INSTITUTE_ID =
  process.argv[2] || "6b0ee719db1cf4f1dd13a0c9";

const runAudit = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  if (!mongoose.Types.ObjectId.isValid(TARGET_INSTITUTE_ID)) {
    throw new Error("Invalid target institute ObjectId.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const [
    { default: getInstituteModel },
    { default: User },
    { default: HallTicket },
    { default: Exam },
    { default: Course },
    { default: Student },
  ] = await Promise.all([
    import("../src/models/Institute.js"),
    import("../src/models/User.js"),
    import("../src/models/HallTicket.js"),
    import("../src/models/Exam.js"),
    import("../src/models/Course.js"),
    import("../src/models/Student.js"),
  ]);

  const Institute = getInstituteModel(mongoose.connection);
  const instituteId = new mongoose.Types.ObjectId(
    TARGET_INSTITUTE_ID
  );

  console.log("\n==========================================");
  console.log("PHASE 5.2.1 — PROVISIONING BLOCKER AUDIT");
  console.log("MODE: READ ONLY");
  console.log("==========================================");

  console.log(`Database: ${mongoose.connection.name}`);
  console.log(`Target institute ID: ${TARGET_INSTITUTE_ID}`);

  const institute = await Institute.findById(instituteId).lean();

  if (!institute) {
    throw new Error("Institute not found for supplied ObjectId.");
  }

  console.log("\nTARGET INSTITUTE");
  console.log({
    id: String(institute._id),
    name: institute.name,
    slug: institute.slug,
    status: institute.status,
    provisioningStatus: institute.provisioningStatus,
  });

  // 1. Admin account audit
  console.log("\n1. ADMIN ACCOUNT AUDIT");

  const assignedAdmins = await User.find({
    instituteId,
    role: "admin",
  })
    .select("_id name email role status instituteId")
    .lean();

  console.log(
    `Admin accounts assigned to target institute: ${assignedAdmins.length}`
  );

  console.log(
    assignedAdmins.map((user) => ({
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      instituteId: String(user.instituteId),
    }))
  );

  console.log("\n2. OTHER ACTIVE ADMIN ACCOUNTS");

  const otherAdmins = await User.find({
    role: "admin",
    status: "active",
    instituteId: { $ne: instituteId },
  })
    .select("_id name role status instituteId")
    .limit(50)
    .lean();

  console.log(
    otherAdmins.map((user) => ({
      id: String(user._id),
      name: user.name,
      role: user.role,
      status: user.status,
      instituteId: user.instituteId
        ? String(user.instituteId)
        : null,
    }))
  );

  // 3. HallTicket ownership audit
  console.log("\n3. HALL TICKET OWNERSHIP AUDIT");

  const missingTickets = await HallTicket.find({
    $or: [
      { instituteId: { $exists: false } },
      { instituteId: null },
    ],
  })
    .select(
      "_id hallTicketNo exam_id course_id student_id status"
    )
    .lean();

  console.log(
    `Missing HallTicket instituteId count: ${missingTickets.length}`
  );

  const ticketReport = [];

  for (const ticket of missingTickets) {
    const [exam, course, student] = await Promise.all([
      Exam.findById(ticket.exam_id)
        .select("_id instituteId")
        .lean(),

      Course.findById(ticket.course_id)
        .select("_id instituteId")
        .lean(),

      Student.findById(ticket.student_id)
        .select("_id instituteId")
        .lean(),
    ]);

    ticketReport.push({
      hallTicketId: String(ticket._id),
      hallTicketNo: ticket.hallTicketNo || null,
      status: ticket.status,

      examId: ticket.exam_id
        ? String(ticket.exam_id)
        : null,
      examInstituteId: exam?.instituteId
        ? String(exam.instituteId)
        : null,

      courseId: ticket.course_id
        ? String(ticket.course_id)
        : null,
      courseInstituteId: course?.instituteId
        ? String(course.instituteId)
        : null,

      studentId: ticket.student_id
        ? String(ticket.student_id)
        : null,
      studentInstituteId: student?.instituteId
        ? String(student.instituteId)
        : null,

      linkedRecordsFound: {
        exam: Boolean(exam),
        course: Boolean(course),
        student: Boolean(student),
      },
    });
  }

  console.log(JSON.stringify(ticketReport, null, 2));

  console.log("\n4. TARGET INSTITUTE HALL TICKET COUNT");

  console.log(
    await HallTicket.countDocuments({ instituteId })
  );

  console.log("\n==========================================");
  console.log("AUDIT COMPLETED");
  console.log("MODE: READ ONLY");
  console.log("NO DATABASE CHANGES");
  console.log("==========================================");
};

try {
  await runAudit();
} catch (error) {
  console.error("\nAudit failed:");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
