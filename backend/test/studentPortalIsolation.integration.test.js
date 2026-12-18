import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
const domainRunId = runId.replaceAll("_", "-");
const databaseName = `ems_student_portal_security_test_${runId}`;
const mongodbUri =
  process.env.EMS_STUDENT_PORTAL_TEST_URI ||
  `mongodb://127.0.0.1:27017/${databaseName}`;

const assertIsolatedTestUri = (uri) => {
  const parsed = new URL(uri);
  const host = parsed.hostname.toLowerCase();
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

  assert.ok(
    ["127.0.0.1", "localhost", "::1"].includes(host),
    "Integration tests only accept a local MongoDB server."
  );
  assert.ok(
    /^ems_student_portal_security_test_[a-z0-9_]+$/i.test(dbName),
    "Integration tests require a dedicated ems_student_portal_security_test_* database."
  );
  return dbName;
};

const database = assertIsolatedTestUri(mongodbUri);
process.env.MONGO_URI = mongodbUri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `access-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `refresh-${runId}-${crypto.randomBytes(20).toString("hex")}`;
process.env.JWT_ACCESS_EXPIRES_IN = "15m";
process.env.JWT_REFRESH_EXPIRES_IN = "1h";
delete process.env.EMS_DEV_INSTITUTE_ID;

let mongoose;
let server;
let baseUrl;
let Institute;
let User;
let Student;
let Course;
let Batch;
let StudentAdmission;
let Attendance;
let Payment;
let Subject;
let Exam;
let HallTicket;
let ExamResult;
let ExamAccessRequest;
let SupportTicket;
let SupportMessage;
let LeaveRequest;
let Certificate;
let InstituteSettings;
let Note;
let Assignment;
let AssignmentSubmissionVersion;
let bundles;
let tokens;
const createdFiles = [];

const request = async (
  institute,
  route,
  { token, method = "GET", body, form, headers = {}, origin = true } = {}
) => {
  const requestHeaders = { ...headers };
  if (origin && institute?.domain) {
    requestHeaders.host = institute.domain;
    requestHeaders.origin = `http://${institute.domain}`;
  }
  if (token) requestHeaders.authorization = `Bearer ${token}`;

  let payload;
  if (form) {
    const formResponse = new Response(form);
    const contentType = formResponse.headers.get("content-type");
    if (contentType) requestHeaders["content-type"] = contentType;
    payload = Buffer.from(await formResponse.arrayBuffer());
    requestHeaders["content-length"] = payload.byteLength;
  } else if (body !== undefined) {
    requestHeaders["content-type"] = "application/json";
    payload = JSON.stringify(body);
    requestHeaders["content-length"] = Buffer.byteLength(payload);
  }

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path: route,
        method,
        headers: requestHeaders,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const contentType = res.headers["content-type"] || "";
          let data = text;
          if (contentType.includes("application/json")) {
            try {
              data = JSON.parse(text);
            } catch {
              data = text;
            }
          }
          resolve({
            status: res.statusCode,
            data,
            response: {
              status: res.statusCode,
              headers: {
                get: (name) => {
                  const val = res.headers[String(name).toLowerCase()];
                  return Array.isArray(val) ? val.join("; ") : val || null;
                },
              },
            },
          });
        });
      }
    );

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
};

const login = async (
  bundle,
  role = "student",
  user = bundle.studentUser,
  password = role === "admin" ? "TestAdminPassword!234" : "TestStudentPassword!234"
) => {
  const response = await request(bundle.institute, "/api/auth/login", {
    method: "POST",
    body: { email: user.email, password, role },
  });
  assert.equal(response.status, 200, `login failed for ${user.email}: ${JSON.stringify(response.data)}`);
  return response.data.data.accessToken;
};

const dateOnly = (date) => date.toISOString().slice(0, 10);
const timeOnly = (date) =>
  `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;

const makeBundle = async (key) => {
  const institute = await Institute.create({
    name: `Security Test Institute ${key} ${runId}`,
    slug: `security-test-${key}-${domainRunId}`,
    contactEmail: `${key}-${runId}@test.invalid`,
    databaseName: `shared-db-record-${key}-${runId}`,
    domain: `${key}-${domainRunId}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });
  const instituteId = institute._id;

  const adminUser = await User.create({
    name: `Test Admin ${key}`,
    email: `admin-${key}-${runId}@test.invalid`,
    password: "TestAdminPassword!234",
    role: "admin",
    status: "active",
    instituteId,
  });

  const student = await Student.create({
    rollNo: `ROLL-${key}-${runId}`,
    firstName: `Student${key}`,
    surname: "Portal",
    mobile: `900000${key === "a" ? "0001" : "0002"}`,
    email: `student-${key}-${runId}@test.invalid`,
    status: "active",
    instituteId,
    uploadDocument: [
      {
        originalName: `record-${key}.pdf`,
        fileName: `doc-${key}-${runId}.pdf`,
        filePath: `private_uploads/students/doc-${key}-${runId}.pdf`,
        mimeType: "application/pdf",
        fileSize: 8,
        uploadedAt: new Date(),
      },
    ],
  });

  const studentUser = await User.create({
    name: `Student ${key}`,
    email: `student-login-${key}-${runId}@test.invalid`,
    password: "TestStudentPassword!234",
    role: "student",
    status: "active",
    studentRecord: student._id,
    instituteId,
  });

  const course = await Course.create({
    courseTitle: `Enrolled Course ${key}`,
    courseType: "Online",
    courseCategory: "Security Test",
    mrp: 100,
    price: 100,
    status: "Published",
    instituteId,
  });
  const recommendedCourse = await Course.create({
    courseTitle: `Recommended Course ${key}`,
    courseType: "Online",
    mrp: 200,
    price: 150,
    status: "Published",
    recommended: true,
    instituteId,
  });
  const batch = await Batch.create({
    course_id: course._id,
    batch_name: `Batch ${key} ${runId}`,
    max_seats: 20,
    available_seats: 19,
    status: "Ongoing",
    instituteId,
  });
  const admission = await StudentAdmission.create({
    student_id: student._id,
    course_id: course._id,
    batch_id: batch._id,
    course_fee: 100,
    final_amount: 100,
    paid_amount: 100,
    admission_date: new Date(Date.now() - 86400000),
    status: "Active",
    instituteId,
  });
  const attendance = await Attendance.create({
    student_id: student._id,
    course_id: course._id,
    batch_id: batch._id,
    attendance_date: new Date(Date.now() - 86400000),
    status: "Present",
    marked_by: adminUser._id,
    instituteId,
  });
  const payment = await Payment.create({
    student_id: student._id,
    admission_id: admission._id,
    amount: 100,
    payment_date: new Date(),
    payment_mode: "UPI",
    receipt_no: `RECEIPT-${key}-${runId}`,
    status: "Verified",
    instituteId,
  });
  const subject = await Subject.create({
    subjectName: `Subject ${key}`,
    subjectCode: `SUB-${key}-${runId}`.toUpperCase(),
    status: "Active",
    instituteId,
    questionBank: [
      {
        questionText: "Which option is correct?",
        optionA: "Correct",
        optionB: "Incorrect B",
        optionC: "Incorrect C",
        optionD: "Incorrect D",
        correctAnswer: "A",
      },
    ],
  });
  const questionId = subject.questionBank[0]._id;
  const exam = await Exam.create({
    course_id: course._id,
    totalQuestions: 1,
    totalMarks: 10,
    marksPerQuestion: 10,
    selectedQuestions: [{ subject_id: subject._id, question_id: questionId }],
    instituteId,
  });

  const localNow = new Date(Date.now() + 330 * 60 * 1000);
  const startsAt = new Date(localNow.getTime() - 15 * 60 * 1000);
  const endsAt = new Date(localNow.getTime() + 90 * 60 * 1000);
  const examDate = new Date(`${dateOnly(localNow)}T00:00:00.000Z`);
  const ticket = await HallTicket.create({
    exam_id: exam._id,
    course_id: course._id,
    student_id: student._id,
    hallTicketNo: `TICKET-${key}-${runId}`,
    examDate,
    startTime: timeOnly(startsAt),
    endTime: timeOnly(endsAt),
    reportingTime: timeOnly(startsAt),
    status: "Active",
    instituteId,
  });
  await ExamAccessRequest.create({
    exam_id: exam._id,
    course_id: course._id,
    ticket_id: ticket._id,
    student_id: student._id,
    status: "Approved",
    reviewedBy: adminUser._id,
    instituteId,
  });

  const supportTicket = await SupportTicket.create({
    instituteId,
    ticketNumber: `TICKET-${key}-${runId}`,
    student_id: student._id,
    title: `Question ${key}`,
    description: "Test support ticket description",
    category: "General Inquiry",
    priority: "Medium",
    status: "Open",
  });
  const supportMessage = await SupportMessage.create({
    instituteId,
    ticket_id: supportTicket._id,
    sender_id: studentUser._id,
    sender_role: "student",
    message: "Initial test message",
    isInternal: false,
  });

  const leaveRequest = await LeaveRequest.create({
    instituteId,
    student_id: student._id,
    admission_id: admission._id,
    course_id: course._id,
    batch_id: batch._id,
    leave_type: "Sick Leave",
    from_date: new Date(Date.now() + 6 * 86400000),
    to_date: new Date(Date.now() + 6 * 86400000),
    reason: "Seeded pending leave for ownership tests",
    status: "Pending",
  });
  const note = await Note.create({
    instituteId,
    title: `Published Note ${key}`,
    description: "Student note fixture",
    course_id: course._id,
    createdBy: adminUser._id,
    status: "Published",
    publishedAt: new Date(),
    attachments: [{
      originalName: `note-${key}.txt`,
      storedName: `note-${key}-${runId}.txt`,
      mimeType: "text/plain",
      fileSize: 9,
    }],
  });
  const assignment = await Assignment.create({
    instituteId,
    title: `Published Assignment ${key}`,
    description: "Student assignment fixture",
    course_id: course._id,
    batch_ids: [],
    total_marks: 10,
    dueAt: new Date(Date.now() + 3 * 86400000),
    status: "Published",
    createdBy: adminUser._id,
    publishedAt: new Date(),
    attachments: [{
      originalName: `assignment-${key}.txt`,
      storedName: `assignment-${key}-${runId}.txt`,
      mimeType: "text/plain",
      fileSize: 15,
    }],
  });
  const noteFile = path.resolve(process.cwd(), "private_uploads", "notes", `note-${key}-${runId}.txt`);
  const assignmentFile = path.resolve(process.cwd(), "private_uploads", "assignments", `assignment-${key}-${runId}.txt`);
  await fs.mkdir(path.dirname(noteFile), { recursive: true });
  await fs.mkdir(path.dirname(assignmentFile), { recursive: true });
  await fs.writeFile(noteFile, "note test");
  await fs.writeFile(assignmentFile, "assignment file");
  createdFiles.push(noteFile, assignmentFile);
  await InstituteSettings.create({
    instituteId,
    key: "default",
    instituteName: `Institute ${key}`,
  });

  return {
    institute,
    adminUser,
    student,
    studentUser,
    course,
    recommendedCourse,
    batch,
    admission,
    attendance,
    payment,
    subject,
    exam,
    ticket,
    supportTicket,
    supportMessage,
    leaveRequest,
    note,
    assignment,
  };
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(mongodbUri, { serverSelectionTimeoutMS: 5000 });

  const getInstituteModel = (await import("../src/models/Institute.js")).default;
  Institute = getInstituteModel(mongoose.connection);
  const modelModules = await Promise.all([
    ["User", "../src/models/User.js"],
    ["Student", "../src/models/Student.js"],
    ["Course", "../src/models/Course.js"],
    ["Batch", "../src/models/Batch.js"],
    ["StudentAdmission", "../src/models/StudentAdmission.js"],
    ["Attendance", "../src/models/Attendance.js"],
    ["Payment", "../src/models/Payment.js"],
    ["Subject", "../src/models/Subject.js"],
    ["Exam", "../src/models/Exam.js"],
    ["HallTicket", "../src/models/HallTicket.js"],
    ["ExamResult", "../src/models/ExamResult.js"],
    ["ExamAccessRequest", "../src/models/ExamAccessRequest.js"],
    ["SupportTicket", "../src/models/SupportTicket.js"],
    ["SupportMessage", "../src/models/SupportMessage.js"],
    ["LeaveRequest", "../src/models/LeaveRequest.js"],
    ["Certificate", "../src/models/Certificate.js"],
    ["InstituteSettings", "../src/models/InstituteSettings.js"],
    ["Note", "../src/models/Note.js"],
    ["Assignment", "../src/models/Assignment.js"],
    ["AssignmentSubmissionVersion", "../src/models/AssignmentSubmissionVersion.js"],
  ].map(async ([name, modulePath]) => [name, (await import(modulePath)).default]));
  const models = Object.fromEntries(modelModules);
  ({
    User,
    Student,
    Course,
    Batch,
    StudentAdmission,
    Attendance,
    Payment,
    Subject,
    Exam,
    HallTicket,
    ExamResult,
    ExamAccessRequest,
    SupportTicket,
    SupportMessage,
    LeaveRequest,
    Certificate,
    InstituteSettings,
    Note,
    Assignment,
    AssignmentSubmissionVersion,
  } = models);

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  bundles = {
    a: await makeBundle("a"),
    b: await makeBundle("b"),
  };
  tokens = {
    aStudent: await login(bundles.a),
    bStudent: await login(bundles.b),
    aAdmin: await login(bundles.a, "admin", bundles.a.adminUser),
    bAdmin: await login(bundles.b, "admin", bundles.b.adminUser),
  };

  const attacker = await User.create({
    name: "Mismatched Linked Student",
    email: `mismatch-${runId}@test.invalid`,
    password: "TestStudentPassword!234",
    role: "student",
    status: "active",
    studentRecord: bundles.a.student._id,
    instituteId: bundles.b.institute._id,
  });
  tokens.bMismatchedStudent = await login(bundles.b, "student", attacker);
});

after(async () => {
  if (AssignmentSubmissionVersion && bundles?.a && bundles?.b) {
    const versions = await AssignmentSubmissionVersion.find({
      instituteId: { $in: [bundles.a.institute._id, bundles.b.institute._id] },
    })
      .select("files.storedName")
      .lean();
    const assignmentDirectory = path.resolve(process.cwd(), "private_uploads", "assignments");
    for (const file of versions.flatMap((version) => version.files || [])) {
      const fileName = path.basename(file.storedName || "");
      if (!/^[0-9a-f-]{36}\.pdf$/i.test(fileName)) continue;
      const filePath = path.resolve(assignmentDirectory, fileName);
      if (filePath.startsWith(assignmentDirectory + path.sep)) {
        await fs.rm(filePath, { force: true }).catch(() => {});
      }
    }
  }
  for (const file of createdFiles) {
    await fs.rm(file, { force: true }).catch(() => {});
  }
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose?.connection?.readyState) {
    await mongoose.disconnect();
  }
  console.log(`Isolated test database retained for inspection: ${database}`);
});

test(
  "Student Portal enforces two-institute isolation over HTTP",
  { timeout: 120000 },
  async (t) => {
    const a = bundles.a;
    const b = bundles.b;

    await t.test("trusted institute context and student binding", async () => {
      const aDashboard = await request(a.institute, "/api/student-portal/dashboard", { token: tokens.aStudent });
      const bDashboard = await request(b.institute, "/api/student-portal/dashboard?instituteId=" + a.institute._id + "&studentRecord=" + a.student._id, { token: tokens.bStudent });
      assert.equal(aDashboard.status, 200);
      assert.equal(bDashboard.status, 200);
      assert.equal(aDashboard.data.data.student.id, String(a.student._id));
      assert.equal(bDashboard.data.data.student.id, String(b.student._id));
      assert.equal(bDashboard.data.data.student.id === String(a.student._id), false);

      const substitutedLink = await request(b.institute, "/api/student-portal/dashboard", { token: tokens.bMismatchedStudent });
      assert.equal(substitutedLink.status, 404);

      const mismatchedDomain = await request(a.institute, "/api/student-portal/dashboard", { token: tokens.bStudent });
      assert.equal(mismatchedDomain.status, 401);

      const missingContext = await request(a.institute, "/api/student-portal/dashboard", { token: tokens.aStudent, origin: false });
      assert.equal(missingContext.status, 400);
      const invalidContext = await request({ domain: `unknown-${domainRunId}.test.invalid` }, "/api/student-portal/dashboard", { token: tokens.aStudent });
      assert.equal(invalidContext.status, 404);
      assert.equal((await request(b.institute, `/api/student-portal/admin/account/${b.student._id}`, { token: tokens.bStudent })).status, 403);
    });

    await t.test("dashboard, courses, recommendations, attendance, fees and admission details", async () => {
      for (const [bundle, token, foreign] of [[a, tokens.aStudent, b], [b, tokens.bStudent, a]]) {
        const dashboard = await request(bundle.institute, "/api/student-portal/dashboard", { token });
        const courses = await request(bundle.institute, "/api/student-portal/courses?instituteId=" + foreign.institute._id, { token });
        const recommended = await request(bundle.institute, "/api/student-portal/recommended-courses", { token });
        const attendance = await request(bundle.institute, "/api/student-portal/attendance", { token });
        const fees = await request(bundle.institute, "/api/student-portal/fees", { token });
        const admissionDetails = await request(bundle.institute, "/api/student-portal/admission-details", { token });
        for (const response of [dashboard, courses, recommended, attendance, fees, admissionDetails]) assert.equal(response.status, 200);
        assert.ok(courses.data.data.courses.some((item) => item.course?.id === String(bundle.course._id)));
        assert.equal(courses.data.data.courses.some((item) => item.course?.id === String(foreign.course._id)), false);
        assert.ok(recommended.data.data.courses.some((item) => item.id === String(bundle.recommendedCourse._id)));
        assert.equal(recommended.data.data.courses.some((item) => item.id === String(foreign.recommendedCourse._id)), false);
        assert.equal(fees.data.data.payments.some((item) => item.id === String(bundle.payment._id)), true);
        assert.equal(fees.data.data.payments.some((item) => item.id === String(foreign.payment._id)), false);
        assert.equal(admissionDetails.data.data.admissions.length, 1);
        assert.equal(String(admissionDetails.data.data.admissions[0].id), String(bundle.admission._id));
      }
    });

    await t.test("profile updates, photos and student documents stay on the linked record", async () => {
      const profile = await request(b.institute, "/api/student-portal/profile", { token: tokens.bStudent });
      assert.equal(profile.status, 200);
      const update = await request(b.institute, "/api/student-portal/profile", {
        token: tokens.bStudent,
        method: "PUT",
        body: { firstName: "UpdatedStudentB", instituteId: a.institute._id, studentRecord: a.student._id },
      });
      assert.equal(update.status, 200);
      assert.equal(String((await Student.findById(a.student._id)).firstName), "Studenta");
      assert.equal(String((await Student.findById(b.student._id)).firstName), "UpdatedStudentB");

      const form = new FormData();
      form.append("profileImage", new Blob([Buffer.from("test-image")], { type: "image/png" }), `security-${runId}.png`);
      const photo = await request(b.institute, "/api/student-portal/profile/photo", { token: tokens.bStudent, method: "POST", form });
      assert.equal(photo.status, 200);
      const photoPath = path.resolve(process.cwd(), "uploads", "students", path.basename(photo.data.data.profileImage));
      assert.ok(photoPath.startsWith(path.resolve(process.cwd(), "uploads", "students") + path.sep));
      createdFiles.push(photoPath);

      const docsPath = path.resolve(process.cwd(), "private_uploads", "students", "documents", `doc-b-${runId}.pdf`);
      await fs.mkdir(path.dirname(docsPath), { recursive: true });
      await fs.writeFile(docsPath, "%PDF-test");
      createdFiles.push(docsPath);
      const docs = await request(b.institute, "/api/student-portal/documents", { token: tokens.bStudent });
      assert.equal(docs.status, 200);
      assert.equal(docs.data.data.documents.length, 1);
      const documentId = String(b.student.uploadDocument[0]._id);
      for (const suffix of ["view", "download"]) {
        const own = await request(b.institute, `/api/student-portal/documents/${documentId}/${suffix}`, { token: tokens.bStudent });
        const foreign = await request(b.institute, `/api/student-portal/documents/${String(a.student.uploadDocument[0]._id)}/${suffix}`, { token: tokens.bStudent });
        assert.equal(own.status, 200);
        assert.equal(foreign.status, 404);
      }

      const seeded = await request(b.institute, "/api/student-portal/documents", { token: tokens.bStudent });
      assert.equal(seeded.data.data.documents[0].id, documentId);
    });

    await t.test("exam listings, access requests, start, submit and result IDs are tenant-scoped", async () => {
      for (const [bundle, token, foreign] of [[a, tokens.aStudent, b], [b, tokens.bStudent, a]]) {
        const exams = await request(bundle.institute, "/api/student-portal/exams", { token });
        assert.equal(exams.status, 200);
        assert.equal(exams.data.data.exams.length, 1);
        assert.equal(exams.data.data.exams[0].ticketId, String(bundle.ticket._id));
        assert.equal((await request(bundle.institute, `/api/student-portal/exams/${bundle.ticket._id}/instructions`, { token })).status, 200);
        assert.equal((await request(bundle.institute, `/api/student-portal/exams/${bundle.ticket._id}/access-request`, { token })).status, 200);
        assert.equal((await request(bundle.institute, `/api/student-portal/exams/${bundle.ticket._id}/access-request`, { token, method: "POST", body: { instituteId: foreign.institute._id } })).status, 200);
        assert.equal((await request(bundle.institute, `/api/student-portal/exams/${foreign.ticket._id}/instructions`, { token })).status, 404);
        assert.equal((await request(bundle.institute, `/api/student-portal/exams/${foreign.ticket._id}/access-request`, { token })).status, 404);
        assert.equal((await request(bundle.institute, `/api/student-portal/exams/${foreign.ticket._id}/access-request`, { token, method: "POST", body: {} })).status, 404);
      }

      for (const [bundle, token, foreign] of [[a, tokens.aStudent, b], [b, tokens.bStudent, a]]) {
        const start = await request(bundle.institute, `/api/student-portal/exams/${bundle.ticket._id}/start`, { token, method: "POST", body: { instituteId: foreign.institute._id } });
        assert.equal(start.status, 200, JSON.stringify(start.data));
        const foreignStart = await request(bundle.institute, `/api/student-portal/exams/${foreign.ticket._id}/start`, { token, method: "POST", body: {} });
        const foreignSubmit = await request(bundle.institute, `/api/student-portal/exams/${foreign.ticket._id}/submit`, { token, method: "POST", body: { answers: [] } });
        assert.equal(foreignStart.status, 404);
        assert.equal(foreignSubmit.status, 404);
        const submit = await request(bundle.institute, `/api/student-portal/exams/${bundle.ticket._id}/submit`, {
          token,
          method: "POST",
          body: {
            instituteId: foreign.institute._id,
            answers: [{ subjectId: String(bundle.subject._id), questionId: String(bundle.subject.questionBank[0]._id), answer: "A" }],
          },
        });
        assert.equal(submit.status, 200, JSON.stringify(submit.data));
        assert.equal(submit.data.data.obtainedMarks, 10);
        assert.equal(submit.data.data.percentage, 100);
      }

      const aResults = await request(a.institute, "/api/student-portal/exams/results", { token: tokens.aStudent });
      const bResults = await request(b.institute, "/api/student-portal/exams/results", { token: tokens.bStudent });
      assert.equal(aResults.status, 200);
      assert.equal(bResults.status, 200);
      const resultA = await ExamResult.findOne({ student_id: a.student._id, instituteId: a.institute._id });
      const resultB = await ExamResult.findOne({ student_id: b.student._id, instituteId: b.institute._id });
      assert.equal((await request(b.institute, `/api/student-portal/exams/results/${resultA._id}`, { token: tokens.bStudent })).status, 404);
      assert.equal((await request(a.institute, `/api/student-portal/exams/results/${resultB._id}`, { token: tokens.aStudent })).status, 404);
      assert.equal((await request(a.institute, `/api/student-portal/exams/results/${resultA._id}`, { token: tokens.aStudent })).status, 200);
      assert.equal((await request(b.institute, `/api/student-portal/exams/results/${resultB._id}`, { token: tokens.bStudent })).status, 200);
    });

    await t.test("support tickets, replies and admin mutations enforce both tenant and student ownership", async () => {
      const created = await request(b.institute, "/api/support/tickets", {
        token: tokens.bStudent,
        method: "POST",
        body: { title: "New B ticket", description: "Ticket created by B", category: "General Inquiry", instituteId: a.institute._id },
      });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      assert.equal(String(created.data.data.instituteId), String(b.institute._id));
      const ticketId = created.data.data._id;
      assert.equal((await request(b.institute, "/api/support/tickets/my", { token: tokens.bStudent })).status, 200);
      assert.equal((await request(b.institute, `/api/support/tickets/${ticketId}`, { token: tokens.bStudent })).status, 200);
      assert.equal((await request(b.institute, `/api/support/tickets/${a.supportTicket._id}`, { token: tokens.bStudent })).status, 404);
      assert.equal((await request(b.institute, `/api/support/tickets/${a.supportTicket._id}/messages`, { token: tokens.bStudent })).status, 404);
      assert.equal((await request(b.institute, `/api/support/tickets/${ticketId}/messages`, { token: tokens.bStudent, method: "POST", body: { message: "B reply" } })).status, 201);
      assert.equal((await request(b.institute, `/api/support/admin/tickets/${a.supportTicket._id}`, { token: tokens.bAdmin })).status, 404);
      assert.equal((await request(b.institute, `/api/support/admin/tickets/${ticketId}/messages`, { token: tokens.bAdmin })).status, 200);
      assert.equal((await request(b.institute, `/api/support/admin/tickets/${ticketId}/messages`, { token: tokens.bAdmin, method: "POST", body: { message: "Admin B reply" } })).status, 201);
      assert.equal((await request(b.institute, `/api/support/admin/tickets/${a.supportTicket._id}/messages`, { token: tokens.bAdmin })).status, 404);
      assert.equal((await request(b.institute, `/api/support/admin/tickets/${a.supportTicket._id}/status`, { token: tokens.bAdmin, method: "PATCH", body: { status: "Closed" } })).status, 404);
      assert.equal((await request(b.institute, `/api/support/admin/tickets/${ticketId}/status`, { token: tokens.bAdmin, method: "PATCH", body: { status: "In Progress", instituteId: a.institute._id } })).status, 200);
      const adminTickets = await request(b.institute, "/api/support/admin/tickets", { token: tokens.bAdmin, headers: { "x-test-query": "" } });
      assert.equal(adminTickets.status, 200);
      assert.equal(adminTickets.data.data.tickets.some((ticket) => String(ticket._id) === String(a.supportTicket._id)), false);
    });

    await t.test("leave creation, cancellation, approval and attendance side effects are tenant-scoped", async () => {
      assert.equal((await request(b.institute, "/api/student-portal/leave/admissions", { token: tokens.bStudent })).status, 200);
      assert.equal((await request(b.institute, "/api/student-portal/leave", { token: tokens.bStudent })).status, 200);

      const nextDay = new Date(Date.now() + 5 * 86400000);
      const from = dateOnly(nextDay);
      const body = { admission_id: String(b.admission._id), leave_type: "Sick Leave", from_date: from, to_date: from, reason: "Test leave", instituteId: a.institute._id };
      const created = await request(b.institute, "/api/student-portal/leave", { token: tokens.bStudent, method: "POST", body });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const requestId = created.data.data._id;
      assert.equal(String(created.data.data.instituteId), String(b.institute._id));
      const crossAdmission = await request(b.institute, "/api/student-portal/leave", { token: tokens.bStudent, method: "POST", body: { ...body, admission_id: String(a.admission._id), from_date: dateOnly(new Date(Date.now() + 7 * 86400000)), to_date: dateOnly(new Date(Date.now() + 7 * 86400000)) } });
      assert.equal(crossAdmission.status, 404);
      assert.equal((await request(b.institute, `/api/student-portal/leave/${a.leaveRequest._id}/cancel`, { token: tokens.bStudent, method: "PATCH" })).status, 404);
      assert.equal((await request(b.institute, `/api/student-portal/leave/${requestId}/cancel`, { token: tokens.bStudent, method: "PATCH" })).status, 200);

      const approvalDate = dateOnly(new Date(Date.now() + 8 * 86400000));
      const approveReq = await request(b.institute, "/api/student-portal/leave", { token: tokens.bStudent, method: "POST", body: { ...body, from_date: approvalDate, to_date: approvalDate } });
      assert.equal(approveReq.status, 201);
      assert.equal((await request(b.institute, `/api/leave-requests/${a.leaveRequest._id}/review`, { token: tokens.bAdmin, method: "PATCH", body: { decision: "Approved" } })).status, 404);
      const approved = await request(b.institute, `/api/leave-requests/${approveReq.data.data._id}/review`, { token: tokens.bAdmin, method: "PATCH", body: { decision: "Approved", instituteId: a.institute._id } });
      assert.equal(approved.status, 200, JSON.stringify(approved.data));
      assert.ok(await Attendance.exists({ student_id: b.student._id, instituteId: b.institute._id, status: "Leave" }));
      assert.equal(await Attendance.exists({ student_id: a.student._id, instituteId: b.institute._id, status: "Leave" }), null);
    });

    await t.test("certificate lists are owner-scoped; PDF route availability is recorded", async () => {
      const resultA = await ExamResult.findOne({ student_id: a.student._id, instituteId: a.institute._id });
      const resultB = await ExamResult.findOne({ student_id: b.student._id, instituteId: b.institute._id });
      const makeCertificate = (bundle, result, state) => Certificate.create({
        instituteId: bundle.institute._id,
        student_id: bundle.student._id,
        course_id: bundle.course._id,
        exam_id: bundle.exam._id,
        exam_result_id: result._id,
        certificateNo: `CERT-${bundle.institute._id}-${runId}`,
        verificationCode: `VERIFY-${bundle.institute._id}-${runId}`,
        certificateType: "COURSE_COMPLETION",
        studentNameSnapshot: `Student ${bundle.institute.name}`,
        courseNameSnapshot: bundle.course.courseTitle,
        totalMarksSnapshot: 10,
        obtainedMarksSnapshot: 10,
        percentageSnapshot: 100,
        gradeSnapshot: "A+",
        passStatusSnapshot: "Pass",
        issueDate: new Date(),
        generationState: "Generated",
        status: state,
        certificateUrl: `/uploads/certificates/test-${bundle.institute._id}-${runId}.pdf`,
      });
      const certA = await makeCertificate(a, resultA, "Generated");
      const certB = await makeCertificate(b, resultB, "Shared");
      const aList = await request(a.institute, "/api/student-portal/certificates", { token: tokens.aStudent });
      const bList = await request(b.institute, "/api/student-portal/certificates", { token: tokens.bStudent });
      assert.equal(aList.status, 200);
      assert.equal(bList.status, 200);
      assert.equal(aList.data.data.certificates.length, 0);
      assert.equal(bList.data.data.certificates.length, 1);
      assert.equal(bList.data.data.certificates[0].id, String(certB._id));
      assert.equal((await request(b.institute, `/api/student-portal/certificates/${certA._id}/pdf`, { token: tokens.bStudent })).status, 404);
      assert.equal((await request(a.institute, `/api/student-portal/certificates/${certA._id}/pdf`, { token: tokens.aStudent })).status, 404);

      const crossShare = await request(b.institute, `/api/certificates/${certA._id}/share`, { token: tokens.bAdmin, method: "PATCH" });
      assert.equal(crossShare.status, 404);
      const sameShare = await request(a.institute, `/api/certificates/${certA._id}/share`, { token: tokens.aAdmin, method: "PATCH" });
      assert.equal(sameShare.status, 200);
      const sharedList = await request(a.institute, "/api/student-portal/certificates", { token: tokens.aStudent });
      assert.equal(sharedList.status, 200);
      assert.equal(sharedList.data.data.certificates[0].id, String(certA._id));
    });

    await t.test("admin account create/link/password reset cannot cross institute boundaries", async () => {
      const unlinkedStudent = await Student.create({
        rollNo: `UNLINKED-${runId}`,
        firstName: "Unlinked B",
        mobile: "9000000099",
        email: `unlinked-b-${runId}@test.invalid`,
        status: "active",
        instituteId: b.institute._id,
      });
      const created = await request(b.institute, "/api/student-portal/admin/create-account", {
        token: tokens.bAdmin,
        method: "POST",
        body: { studentId: String(unlinkedStudent._id), password: "NewStudentPassword!234", instituteId: a.institute._id },
      });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const createdUser = await User.findById(created.data.data.userId);
      const linkedLogin = await login(b, "student", createdUser, "NewStudentPassword!234");
      assert.ok(linkedLogin);
      const foreignLogin = await request(a.institute, "/api/auth/login", { method: "POST", body: { email: createdUser.email, password: "NewStudentPassword!234", role: "student" } });
      assert.equal(foreignLogin.status, 401);
      const sharedLogin = await request(null, "/api/auth/login", {
        origin: false,
        headers: { origin: "https://education-management-frontend.netlify.app" },
        method: "POST",
        body: { email: createdUser.email, password: "NewStudentPassword!234", role: "student" },
      });
      assert.equal(sharedLogin.status, 200);
      assert.equal(sharedLogin.data.data.user.instituteId, String(b.institute._id));
      const crossDomainAccess = await request(a.institute, "/api/student-portal/dashboard", { token: sharedLogin.data.data.accessToken });
      assert.equal(crossDomainAccess.status, 401);
      assert.equal(crossDomainAccess.data.code, "INSTITUTE_SESSION_MISMATCH");

      const crossCreate = await request(b.institute, "/api/student-portal/admin/create-account", { token: tokens.bAdmin, method: "POST", body: { studentId: String(a.student._id), password: "NewStudentPassword!234" } });
      assert.equal(crossCreate.status, 404);
      const crossLink = await request(b.institute, "/api/student-portal/admin/link-account", { token: tokens.bAdmin, method: "POST", body: { userId: String(createdUser._id), studentId: String(a.student._id) } });
      assert.equal(crossLink.status, 404);
      const linkUser = await User.create({ name: "Unlinked Login B", email: `unlinked-login-b-${runId}@test.invalid`, password: "TestStudentPassword!234", role: "student", status: "active", instituteId: b.institute._id });
      const linkTarget = await Student.create({ rollNo: `LINK-TARGET-${runId}`, firstName: "Link Target B", mobile: "9000000098", email: `link-target-b-${runId}@test.invalid`, status: "active", instituteId: b.institute._id });
      const sameLink = await request(b.institute, "/api/student-portal/admin/link-account", { token: tokens.bAdmin, method: "POST", body: { userId: String(linkUser._id), studentId: String(linkTarget._id), instituteId: a.institute._id } });
      assert.equal(sameLink.status, 200, JSON.stringify(sameLink.data));
      assert.equal((await request(b.institute, `/api/student-portal/admin/account/${a.student._id}`, { token: tokens.bAdmin })).status, 404);
      assert.equal((await request(b.institute, `/api/student-portal/admin/account/${a.student._id}/password`, { token: tokens.bAdmin, method: "PATCH", body: { password: "ResetStudentPassword!234" } })).status, 404);
      const reset = await request(b.institute, `/api/student-portal/admin/account/${unlinkedStudent._id}/password`, { token: tokens.bAdmin, method: "PATCH", body: { password: "ResetStudentPassword!234" } });
      assert.equal(reset.status, 200);
      assert.equal((await request(b.institute, "/api/auth/login", { method: "POST", body: { email: createdUser.email, password: "ResetStudentPassword!234", role: "student" } })).status, 200);
    });

    await t.test("Notes and Assignments only expose admitted same-institute course content", async () => {
      for (const [bundle, token, foreign] of [[a, tokens.aStudent, b], [b, tokens.bStudent, a]]) {
        const notes = await request(bundle.institute, "/api/notes/student", { token });
        const assignments = await request(bundle.institute, "/api/assignments/student", { token });
        assert.equal(notes.status, 200);
        assert.equal(assignments.status, 200);
        assert.equal(notes.data.data.notes.some((item) => item.id === String(bundle.note._id)), true);
        assert.equal(notes.data.data.notes.some((item) => item.id === String(foreign.note._id)), false);
        assert.equal(assignments.data.data.some((item) => item.id === String(bundle.assignment._id)), true);
        assert.equal(assignments.data.data.some((item) => item.id === String(foreign.assignment._id)), false);
        assert.equal((await request(bundle.institute, `/api/notes/student/${bundle.note._id}`, { token })).status, 200);
        assert.equal((await request(bundle.institute, `/api/notes/student/${foreign.note._id}`, { token })).status, 404);
        const noteFileId = String(bundle.note.attachments[0]._id);
        const foreignNoteFileId = String(foreign.note.attachments[0]._id);
        for (const action of ["view", "download"]) {
          assert.equal((await request(bundle.institute, `/api/notes/student/${bundle.note._id}/files/${noteFileId}/${action}`, { token })).status, 200);
          assert.equal((await request(bundle.institute, `/api/notes/student/${foreign.note._id}/files/${foreignNoteFileId}/${action}`, { token })).status, 404);
        }
        assert.equal((await request(bundle.institute, `/api/assignments/student/${bundle.assignment._id}`, { token })).status, 200);
        assert.equal((await request(bundle.institute, `/api/assignments/student/${foreign.assignment._id}`, { token })).status, 404);
        const assignmentFileId = String(bundle.assignment.attachments[0]._id);
        const foreignAssignmentFileId = String(foreign.assignment.attachments[0]._id);
        assert.equal((await request(bundle.institute, `/api/assignments/student/${bundle.assignment._id}/files/${assignmentFileId}/download`, { token })).status, 200);
        assert.equal((await request(bundle.institute, `/api/assignments/student/${foreign.assignment._id}/files/${foreignAssignmentFileId}/download`, { token })).status, 404);

        const form = new FormData();
        form.append("files", new Blob([Buffer.from("%PDF-1.4\nsecurity fixture")], { type: "application/pdf" }), `submission-${bundle.institute._id}.pdf`);
        const submit = await request(bundle.institute, `/api/assignments/student/${bundle.assignment._id}/submit`, { token, method: "POST", form });
        assert.equal(submit.status, 201, JSON.stringify(submit.data));
        const foreignForm = new FormData();
        foreignForm.append("files", new Blob([Buffer.from("%PDF-1.4\nsecurity fixture")], { type: "application/pdf" }), `foreign-${foreign.institute._id}.pdf`);
        const foreignSubmit = await request(bundle.institute, `/api/assignments/student/${foreign.assignment._id}/submit`, { token, method: "POST", form: foreignForm });
        assert.equal(foreignSubmit.status, 404);
        const history = await request(bundle.institute, `/api/assignments/student/${bundle.assignment._id}/history`, { token });
        const foreignHistory = await request(bundle.institute, `/api/assignments/student/${foreign.assignment._id}/history`, { token });
        assert.equal(history.status, 200);
        assert.equal(history.data.data.length, 1);
        assert.equal(foreignHistory.status, 404);
        const version = history.data.data[0];
        const ownDownload = await request(bundle.institute, `/api/assignments/student/${bundle.assignment._id}/history/${version.id}/files/${version.files[0].id}/download`, { token });
        const foreignDownload = await request(bundle.institute, `/api/assignments/student/${foreign.assignment._id}/history/${version.id}/files/${version.files[0].id}/download`, { token });
        assert.equal(ownDownload.status, 200);
        assert.equal(foreignDownload.status, 404);
        assert.equal((await request(bundle.institute, `/api/notes/student?courseId=${foreign.course._id}`, { token })).status, 403);
      }
    });
  }
);

test("test URI refuses every nonlocal or non-test database", () => {
  assert.throws(() => assertIsolatedTestUri("mongodb://example.com/education_management_system"));
  assert.throws(() => assertIsolatedTestUri("mongodb://127.0.0.1/education_management_system"));
  assert.equal(database.startsWith("ems_student_portal_security_test_"), true);
});
