
import dotenv from "dotenv";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

dotenv.config();
mongoose.set("autoIndex", false);

const HALL_TICKET_ID = "6b11aa081e61fb5e701934e3";
const EXPECTED_INSTITUTE_ID = "6b043c48e57a8a80613964cf";
const APPLY_CHANGES = process.argv.includes("--apply");

const run = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const [
    { default: HallTicket },
    { default: Exam },
    { default: Course },
    { default: Student },
    { default: getInstituteModel },
  ] = await Promise.all([
    import("../src/models/HallTicket.js"),
    import("../src/models/Exam.js"),
    import("../src/models/Course.js"),
    import("../src/models/Student.js"),
    import("../src/models/Institute.js"),
  ]);

  const Institute = getInstituteModel(mongoose.connection);

  const ticket = await HallTicket.findById(HALL_TICKET_ID).lean();

  if (!ticket) {
    throw new Error("Specified HallTicket was not found.");
  }

  if (ticket.instituteId) {
    throw new Error(
      `HallTicket already has instituteId: ${ticket.instituteId}`
    );
  }

  if (ticket.status !== "Cancelled") {
    throw new Error(
      `Unexpected HallTicket status: ${ticket.status}. Expected Cancelled.`
    );
  }

  const expectedInstitute = await Institute.findById(
    EXPECTED_INSTITUTE_ID
  ).select("_id name").lean();

  if (!expectedInstitute) {
    throw new Error("Expected IT Learning institute was not found.");
  }

  const [exam, course, student] = await Promise.all([
    Exam.findById(ticket.exam_id).select("_id instituteId").lean(),
    Course.findById(ticket.course_id).select("_id instituteId").lean(),
    Student.findById(ticket.student_id).select("_id instituteId").lean(),
  ]);

  const linkedRecords = [
    ["Exam", exam],
    ["Course", course],
    ["Student", student],
  ];

  for (const [label, record] of linkedRecords) {
    if (!record) {
      throw new Error(`${label} linked to HallTicket was not found.`);
    }

    if (
      String(record.instituteId || "") !== EXPECTED_INSTITUTE_ID
    ) {
      throw new Error(
        `${label} ownership does not match the expected IT Learning institute.`
      );
    }
  }

  console.log("\nHALL TICKET OWNERSHIP VERIFICATION");
  console.log({
    hallTicketId: HALL_TICKET_ID,
    hallTicketNo: ticket.hallTicketNo,
    status: ticket.status,
    expectedInstitute: expectedInstitute.name,
    expectedInstituteId: EXPECTED_INSTITUTE_ID,
    examInstituteId: String(exam.instituteId),
    courseInstituteId: String(course.instituteId),
    studentInstituteId: String(student.instituteId),
    mode: APPLY_CHANGES ? "APPLY" : "DRY RUN",
  });

  if (!APPLY_CHANGES) {
    console.log("\nDRY RUN PASSED.");
    console.log("No database changes were made.");
    console.log(
      "Run again with --apply only after reviewing the verification above."
    );
    return;
  }

  const result = await HallTicket.updateOne(
    {
      _id: ticket._id,
      instituteId: null,
      status: "Cancelled",
    },
    {
      $set: {
        instituteId: new mongoose.Types.ObjectId(
          EXPECTED_INSTITUTE_ID
        ),
      },
    }
  );

  if (result.modifiedCount !== 1) {
    throw new Error(
      `Expected to update exactly one record. Modified: ${result.modifiedCount}`
    );
  }

  const verified = await HallTicket.findById(HALL_TICKET_ID)
    .select("_id hallTicketNo status instituteId")
    .lean();

  if (
    !verified ||
    String(verified.instituteId) !== EXPECTED_INSTITUTE_ID
  ) {
    throw new Error(
      "Post-update verification failed. Inspect the record before continuing."
    );
  }

  console.log("\nOWNERSHIP UPDATE VERIFIED");
  console.log({
    hallTicketId: String(verified._id),
    hallTicketNo: verified.hallTicketNo,
    status: verified.status,
    instituteId: String(verified.instituteId),
    instituteName: expectedInstitute.name,
    modifiedCount: result.modifiedCount,
  });
};

try {
  await run();
} catch (error) {
  console.error("\nHallTicket ownership correction failed:");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
