
import dotenv from "dotenv";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

dotenv.config();
mongoose.set("autoIndex", false);

const TARGET_INSTITUTE_SLUG =
  process.argv[2] || "brightness-classes-institutes";

const runAudit = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const connection = mongoose.connection;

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

  const Institute = getInstituteModel(connection);

  console.log("\n==========================================");
  console.log("PHASE 5.2.1 — PROVISIONING BLOCKER AUDIT");
  console.log("MODE: READ ONLY");
  console.log("==========================================");

  console.log(`Database: ${connection.name}`);
  console.log(`Target institute slug: ${TARGET_INSTITUTE_SLUG}`);

  const institute = await Institute.findOne({
    slug: TARGET_INSTITUTE_SLUG,
  }).lean();

  if (!institute) {
    throw new Error(
      `Institute not found for slug: ${TARGET_INSTITUTE_SLUG}`
    );
  }

  const instituteId = institute._id;

  console.log("\nTARGET INSTITUTE");
  console.log({
    id: String(instituteId),
    name: institute.name,
    slug: institute.slug,
    status: institute.status,
    provisioningStatus: institute.provisioningStatus,
  });

  // --------------------------------------------------
  // 1. ACTIVE ADMIN ACCOUNT AUDIT
  // --------------------------------------------------

  console.log("\n------------------------------------------");
  console.log("1. ACTIVE ADMIN ACCOUNT AUDIT");
  console.log("------------------------------------------");

  const matchingAdmins = await User.find({
    instituteId,
    role: "admin",
    status: "active",
  })
    .select("_id name role status instituteId")
    .lean();

  console.log(
    `Active Admin accounts assigned to institute: ${matchingAdmins.length}`
  );

  console.log(
    matchingAdmins.map((user) => ({
      id: String(user._id),
      name: user.name,
      role: user.role,
      status: user.status,
      instituteId: user.instituteId
        ? String(user.instituteId)
        : null,
    }))
  );

  const activeAdminsWithoutInstitute = await User.find({
    role: "admin",
    status: "active",
    $or: [
      { instituteId: { $exists: false } },
      { instituteId: null },
    ],
  })
    .select("_id name role status")
    .limit(50)
    .lean();

  console.log(
    "\nActive Admin accounts without instituteId (first 50):"
  );

  console.log(
    activeAdminsWithoutInstitute.map((user) => ({
      id: String(user._id),
      name: user.name,
      role: user.role,
      status: user.status,
    }))
  );

  // --------------------------------------------------
  // 2. HALL TICKET OWNERSHIP AUDIT
  // --------------------------------------------------

  console.log("\n------------------------------------------");
  console.log("2. HALL TICKET OWNERSHIP AUDIT");
  console.log("------------------------------------------");

  const missingHallTickets = await HallTicket.find({
    $or: [
      { instituteId: { $exists: false } },
      { instituteId: null },
    ],
  })
    .select(
      "_id hallTicketNo exam_id course_id student_id instituteId status"
    )
    .lean();

  console.log(
    `HallTicket records missing instituteId: ${missingHallTickets.length}`
  );

  const hallTicketReport = [];

  for (const ticket of missingHallTickets) {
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

    hallTicketReport.push({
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

  console.log("\nMissing HallTicket ownership details:");

  console.log(
    JSON.stringify(hallTicketReport, null, 2)
  );

  // --------------------------------------------------
  // 3. TARGET INSTITUTE HALL TICKET COUNT
  // --------------------------------------------------

  const targetInstituteHallTickets =
    await HallTicket.countDocuments({ instituteId });

  console.log("\n------------------------------------------");
  console.log("3. TARGET INSTITUTE HALL TICKET COUNT");
  console.log("------------------------------------------");

  console.log(
    `HallTickets already assigned to target institute: ${targetInstituteHallTickets}`
  );

  console.log("\n==========================================");
  console.log("AUDIT COMPLETED");
  console.log("MODE: READ ONLY");
  console.log("NO DATABASE CHANGES");
  console.log("==========================================\n");
};

try {
  await runAudit();
} catch (error) {
  console.error("\nProvisioning blocker audit failed:");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
