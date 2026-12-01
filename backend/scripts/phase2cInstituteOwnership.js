
/**
 * EMS — PHASE 2C INSTITUTE OWNERSHIP
 *
 * Target: IT Learning Institute
 * ID: 6b043c48e57a8a80613964cf
 *
 * APPLY:
 * node scripts/phase2cInstituteOwnership.js --apply
 *
 * VERIFY:
 * node scripts/phase2cInstituteOwnership.js --verify
 *
 * ROLLBACK:
 * node scripts/phase2cInstituteOwnership.js --rollback
 *
 * Only instituteId is changed.
 * No records are deleted.
 * No indexes or schemas are changed.
 */

import dotenv from "dotenv";
import dns from "node:dns";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";

import connectPlatformDB, {
  getPlatformConnection,
} from "../src/config/platformDb.js";

import getInstituteModel from "../src/models/Institute.js";

dotenv.config();
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const modelsDirectory = path.resolve(
  __dirname,
  "../src/models"
);

const TARGET_INSTITUTE_ID = "6b043c48e57a8a80613964cf";
// Use the live database count.
// The number of records can change during normal development.

const MODEL_NAMES = [
  "AlertNotice",
  "AlertNoticeDismissal",
  "Assignment",
  "AssignmentEvaluation",
  "AssignmentSubmission",
  "AssignmentSubmissionVersion",
  "Attendance",
  "Batch",
  "Category",
  "Certificate",
  "Course",
  "CourseEnquiry",
  "Exam",
  "ExamAccessRequest",
  "ExamResult",
  "Expense",
  "HallTicket",
  "InstituteLogo",
  "InstituteSettings",
  "LeaveRequest",
  "Note",
  "Notification",
  "Payment",
  "PracticeAttempt",
  "PracticeTest",
  "Role",
  "Student",
  "StudentAdmission",
  "Subject",
  "SupportCounter",
  "SupportMessage",
  "SupportTicket",
  "User",
  "WebsiteBannerImage",
  "WebsiteBannerSettings",
  "WebsiteCareerSettings",
  "WebsiteCategoryHighlightSettings",
  "WebsiteCertificateSectionSettings",
  "WebsiteContactSettings",
  "WebsiteCourseCategorySettings",
  "WebsiteFooterSettings",
  "WebsiteFreeVideoSettings",
  "WebsiteHeaderSettings",
  "WebsiteMenuSettings",
  "WebsitePartnerSettings",
  "WebsitePlacementSettings",
  "WebsiteStudyResourceSettings",
  "WebsiteTeamSettings",
  "WebsiteTestimonialSettings",
  "WebsiteTrendingCourseSettings",
];

const targetObjectId = new mongoose.Types.ObjectId(
  TARGET_INSTITUTE_ID
);

const print = (message) => {
  console.log(`\n${message}`);
};

const stop = (message) => {
  throw new Error(`STOP: ${message}`);
};

const loadModels = async () => {
  if (MODEL_NAMES.length !== 50) {
    stop(`Expected 50 models, found ${MODEL_NAMES.length}.`);
  }

  const loaded = [];

  for (const name of MODEL_NAMES) {
    const filePath = path.join(
      modelsDirectory,
      `${name}.js`
    );

    const imported = await import(
      pathToFileURL(filePath).href
    );

    const Model = imported.default;

    if (!Model?.collection || !Model?.schema) {
      stop(`${name} is not a valid Mongoose model.`);
    }

    const institutePath = Model.schema.path("instituteId");

    if (
      !institutePath ||
      institutePath.instance !== "ObjectId"
    ) {
      stop(`${name} does not have an ObjectId instituteId field.`);
    }

    loaded.push({
      name,
      Model,
      collection: Model.collection.collectionName,
    });
  }

  if (
    new Set(loaded.map((item) => item.collection)).size !== 50
  ) {
    stop("Duplicate collection mapping detected.");
  }

  return loaded;
};

const connectDatabases = async () => {
  if (!process.env.MONGO_URI || !process.env.PLATFORM_MONGO_URI) {
    stop("MONGO_URI or PLATFORM_MONGO_URI is missing.");
  }

  await mongoose.connect(process.env.MONGO_URI);

  console.log(
    "Application database:",
    mongoose.connection.name
  );

  const platformConnection = await connectPlatformDB();

  console.log(
    "Platform database:",
    platformConnection.name
  );

  if (mongoose.connection.name !== platformConnection.name) {
    stop("Platform and application database names do not match.");
  }

  const Institute = getInstituteModel(
    getPlatformConnection()
  );

  const institute = await Institute.findById(
    TARGET_INSTITUTE_ID
  )
    .select("_id name status provisioningStatus")
    .lean();

  if (!institute) {
    stop("Target institute was not found in the platform registry.");
  }

  console.log("Target institute:", institute.name);
  console.log("Target institute ID:", TARGET_INSTITUTE_ID);
  console.log("Current status:", institute.status);
  console.log("Provisioning:", institute.provisioningStatus);

  return platformConnection;
};

const getOwnershipCounts = async (item) => {
  const collection = item.Model.collection;

  const [
    total,
    missing,
    assigned,
    conflicting,
  ] = await Promise.all([
    collection.countDocuments({}),

    collection.countDocuments({
      $or: [
        { instituteId: { $exists: false } },
        { instituteId: null },
      ],
    }),

    collection.countDocuments({
      instituteId: targetObjectId,
    }),

    collection.countDocuments({
      instituteId: {
        $exists: true,
        $nin: [null, targetObjectId],
      },
    }),
  ]);

  return {
    model: item.name,
    collection: item.collection,
    total,
    missing,
    assigned,
    conflicting,
  };
};

const inspectAll = async (models) => {
  const rows = [];

  for (const item of models) {
    rows.push(await getOwnershipCounts(item));
  }

  console.table(rows);

  const summary = rows.reduce(
    (result, row) => {
      result.total += row.total;
      result.missing += row.missing;
      result.assigned += row.assigned;
      result.conflicting += row.conflicting;
      return result;
    },
    {
      total: 0,
      missing: 0,
      assigned: 0,
      conflicting: 0,
    }
  );

  print("OWNERSHIP SUMMARY");
  console.table([summary]);

  return { rows, summary };
};

const validateCurrentData = ({ summary }) => {
  if (summary.total === 0) {
    stop("No institute-owned documents were found.");
  }

  if (summary.missing + summary.assigned !== summary.total) {
    stop("Some documents have unexpected ownership values.");
  }

  if (summary.conflicting > 0) {
    stop(
      `${summary.conflicting} records already belong to another institute.`
    );
  }
};

const applyMigration = async (models) => {
  print("STARTING INSTITUTE OWNERSHIP MIGRATION");

  const before = await inspectAll(models);
  validateCurrentData(before);

  let modifiedTotal = 0;

  for (const item of models) {
    const result = await item.Model.collection.updateMany(
      {
        $or: [
          { instituteId: { $exists: false } },
          { instituteId: null },
        ],
      },
      {
        $set: {
          instituteId: targetObjectId,
        },
      }
    );

    modifiedTotal += result.modifiedCount;

    console.log(
      `[UPDATED] ${item.name}: ${result.modifiedCount}`
    );
  }

  print("MIGRATION WRITE COMPLETED");
  console.log("Documents updated:", modifiedTotal);

  const after = await inspectAll(models);

if (
  after.summary.missing !== 0 ||
  after.summary.conflicting !== 0 ||
  after.summary.assigned !== before.summary.total
) {
    stop(
      "Migration completed with unexpected ownership counts. Run --verify and inspect the output."
    );
  }

  print(
  `SUCCESS — ALL ${after.summary.assigned} RECORDS ASSIGNED.`
);
};

const verifyMigration = async (models) => {
  print("VERIFYING INSTITUTE OWNERSHIP");

  const result = await inspectAll(models);

  if (
    result.summary.total === 0 ||
    result.summary.missing !== 0 ||
    result.summary.conflicting !== 0 ||
    result.summary.assigned !== result.summary.total
  ) {
    stop("Ownership verification failed.");
  }

  print(
    `PASS — ALL ${result.summary.total} RECORDS BELONG TO IT LEARNING INSTITUTE.`
  );
};

const rollbackMigration = async (models) => {
  print("ROLLING BACK INSTITUTE OWNERSHIP");

  const before = await inspectAll(models);

if (
  before.summary.total === 0 ||
  before.summary.conflicting !== 0 ||
  before.summary.missing + before.summary.assigned !== before.summary.total
) {
    stop(
      "Unexpected records or ownership values found. Rollback stopped."
    );
  }

  let modifiedTotal = 0;

  for (const item of models) {
    const result = await item.Model.collection.updateMany(
      {
        instituteId: targetObjectId,
      },
      {
        $unset: {
          instituteId: "",
        },
      }
    );

    modifiedTotal += result.modifiedCount;

    console.log(
      `[ROLLED BACK] ${item.name}: ${result.modifiedCount}`
    );
  }

  print("ROLLBACK WRITE COMPLETED");
  console.log("Documents changed:", modifiedTotal);

  const after = await inspectAll(models);

  if (
    after.summary.assigned !== 0 ||
    after.summary.conflicting !== 0
  ) {
    stop("Rollback verification failed.");
  }

  print("ROLLBACK COMPLETED — TARGET OWNERSHIP VALUES REMOVED.");
};

const run = async () => {
  let platformConnection;

  try {
    const modes = ["--apply", "--verify", "--rollback"].filter(
      (mode) => process.argv.includes(mode)
    );

    if (modes.length !== 1) {
      stop("Choose exactly one mode: --apply, --verify, or --rollback.");
    }

    const mode = modes[0];

    print("EMS PHASE 2C — INSTITUTE OWNERSHIP");

    console.log("Mode:", mode);
    console.log("Models:", MODEL_NAMES.length);
    console.log("Expected documents:", EXPECTED_TOTAL);
    console.log("Institute ID:", TARGET_INSTITUTE_ID);

    platformConnection = await connectDatabases();

    const models = await loadModels();

    if (mode === "--apply") {
      await applyMigration(models);
    }

    if (mode === "--verify") {
      await verifyMigration(models);
    }

    if (mode === "--rollback") {
      await rollbackMigration(models);
    }
  } catch (error) {
    console.error("\nPHASE 2C FAILED:");
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    if (platformConnection) {
      await platformConnection.close();
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

run();
