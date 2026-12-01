
/**
 * EMS — PHASE 2C INSTITUTE OWNERSHIP MIGRATION
 *
 * Target institute:
 * IT Learning Institute
 * 6b043c48e57a8a80613964cf
 *
 * Run from backend:
 *
 * 1. Dry run:
 *    node scripts/phase2cInstituteOwnership.js --dry-run
 *
 * 2. Create ownership backup:
 *    node scripts/phase2cInstituteOwnership.js --backup
 *
 * 3. Apply migration (explicit confirmation required):
 *    node scripts/phase2cInstituteOwnership.js --apply --confirm-institute-id=6b043c48e57a8a80613964cf --backup-file=.phase2c-ownership-backups/FILE.json
 *
 * 4. Verify:
 *    node scripts/phase2cInstituteOwnership.js --verify
 *
 * 5. Rollback:
 *    node scripts/phase2cInstituteOwnership.js --rollback --backup-file=.phase2c-ownership-backups/FILE.json
 *
 * SAFETY:
 * - No automatic execution.
 * - Default mode is dry-run.
 * - Only instituteId is modified.
 * - No documents are deleted.
 * - No indexes are changed.
 * - No schema files are modified.
 * - Conflicting instituteId values stop the migration.
 * - Apply requires an explicit institute ID confirmation.
 * - Apply requires a backup created by this script.
 */

import dotenv from "dotenv";
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { fileURLToPath, pathToFileURL } from "node:url";

import connectPlatformDB, {
  getPlatformConnection,
} from "../src/config/platformDb.js";

import getInstituteModel from "../src/models/Institute.js";

dotenv.config();

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, "..");
const modelsDirectory = path.resolve(
  backendRoot,
  "src/models"
);

const TARGET_INSTITUTE_ID = "6b043c48e57a8a80613964cf";
const EXPECTED_TOTAL_DOCUMENTS = 1516;
const BATCH_SIZE = 250;
const BACKUP_DIRECTORY = path.join(
  backendRoot,
  ".phase2c-ownership-backups"
);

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

const EXPECTED_MODEL_COUNT = 50;

const args = process.argv.slice(2);

const hasFlag = (flag) => args.includes(flag);

const getArgument = (prefix) => {
  const item = args.find((value) => value.startsWith(prefix));
  return item ? item.slice(prefix.length) : null;
};

const printSection = (title) => {
  console.log("\n==================================================");
  console.log(title);
  console.log("==================================================");
};

const stop = (message) => {
  throw new Error(`SAFETY STOP: ${message}`);
};

const chunk = (items, size) => {
  const result = [];

  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }

  return result;
};

const getBackupPath = () => {
  const suppliedPath = getArgument("--backup-file=");

  if (!suppliedPath) {
    stop("Provide --backup-file=<path>.");
  }

  const resolved = path.resolve(backendRoot, suppliedPath);

  if (!resolved.startsWith(BACKUP_DIRECTORY + path.sep)) {
    stop(
      "Backup file must be inside backend/.phase2c-ownership-backups/."
    );
  }

  return resolved;
};

const loadModels = async () => {
  if (MODEL_NAMES.length !== EXPECTED_MODEL_COUNT) {
    stop(
      `Expected ${EXPECTED_MODEL_COUNT} models; found ${MODEL_NAMES.length}.`
    );
  }

  const models = [];

  for (const modelName of MODEL_NAMES) {
    const filePath = path.join(
      modelsDirectory,
      `${modelName}.js`
    );

    if (!fs.existsSync(filePath)) {
      stop(`Model file missing: ${filePath}`);
    }

    const imported = await import(
      pathToFileURL(filePath).href
    );

    const Model = imported.default;

    if (!Model?.collection || !Model?.schema) {
      stop(`${modelName} is not a valid Mongoose model.`);
    }

    const ownershipPath = Model.schema.path("instituteId");

    if (!ownershipPath || ownershipPath.instance !== "ObjectId") {
      stop(
        `${modelName} does not have an ObjectId instituteId schema path.`
      );
    }

    models.push({
      name: modelName,
      Model,
      collection: Model.collection.collectionName,
    });
  }

  const collectionNames = models.map((item) => item.collection);

  if (new Set(collectionNames).size !== collectionNames.length) {
    stop("Two or more models point to the same collection.");
  }

  return models;
};

const connectDatabases = async () => {
  if (!process.env.MONGO_URI) {
    stop("MONGO_URI is missing.");
  }

  if (!process.env.PLATFORM_MONGO_URI) {
    stop("PLATFORM_MONGO_URI is missing.");
  }

  await mongoose.connect(process.env.MONGO_URI);

  console.log(
    "Application DB connected:",
    mongoose.connection.name
  );

  const platformConnection = await connectPlatformDB();

  console.log(
    "Platform DB connected:",
    platformConnection.name
  );

  if (mongoose.connection.name !== platformConnection.name) {
    stop(
      "Application and platform database names differ. Verify the shared-database architecture before proceeding."
    );
  }

  return platformConnection;
};

const validateTargetInstitute = async () => {
  const Institute = getInstituteModel(
    getPlatformConnection()
  );

  if (!mongoose.Types.ObjectId.isValid(TARGET_INSTITUTE_ID)) {
    stop("Configured target institute ID is invalid.");
  }

  const institute = await Institute.findById(
    TARGET_INSTITUTE_ID
  )
    .select("_id name status provisioningStatus")
    .lean();

  if (!institute) {
    stop("Target institute does not exist in the platform registry.");
  }

  console.log("\nTarget institute:");
  console.log("Name:", institute.name);
  console.log("ID:", String(institute._id));
  console.log("Status:", institute.status);
  console.log("Provisioning:", institute.provisioningStatus);

  // Ownership migration does not activate the institute.
  // Its current status is intentionally not modified.
  return institute;
};

const inspectModels = async (models) => {
  const rows = [];
  const conflicts = [];

  let total = 0;
  let missing = 0;
  let alreadyAssigned = 0;

  for (const item of models) {
    const collection = item.Model.collection;

    const [
      count,
      missingCount,
      targetCount,
      otherAssignedCount,
    ] = await Promise.all([
      collection.countDocuments({}),
      collection.countDocuments({
        $or: [
          { instituteId: { $exists: false } },
          { instituteId: null },
        ],
      }),
      collection.countDocuments({
        instituteId: new mongoose.Types.ObjectId(
          TARGET_INSTITUTE_ID
        ),
      }),
      collection.countDocuments({
        instituteId: {
            $exists: true,
            $nin: [
            null,
            new mongoose.Types.ObjectId(TARGET_INSTITUTE_ID),
            ],
        },
        }),
    ]);

    const row = {
      model: item.name,
      collection: item.collection,
      total: count,
      missing: missingCount,
      alreadyAssigned: targetCount,
      conflicting: otherAssignedCount,
    };

    rows.push(row);

    total += count;
    missing += missingCount;
    alreadyAssigned += targetCount;

    if (otherAssignedCount > 0) {
      conflicts.push(row);
    }
  }

  return {
    rows,
    conflicts,
    total,
    missing,
    alreadyAssigned,
  };
};

const printInspection = (inspection) => {
  console.table(inspection.rows);

  printSection("OWNERSHIP MIGRATION SUMMARY");

  console.log("Expected models:", EXPECTED_MODEL_COUNT);
  console.log("Total documents:", inspection.total);
  console.log("Missing instituteId:", inspection.missing);
  console.log(
    "Already assigned to target:",
    inspection.alreadyAssigned
  );
  console.log(
    "Collections with conflicting ownership:",
    inspection.conflicts.length
  );
};

const validateInspection = (inspection) => {
  if (inspection.total !== EXPECTED_TOTAL_DOCUMENTS) {
    stop(
      `Expected ${EXPECTED_TOTAL_DOCUMENTS} documents, but found ${inspection.total}. Review the latest audit and update the expected count only after investigating the difference.`
    );
  }

  if (inspection.conflicts.length > 0) {
    console.table(inspection.conflicts);
    stop(
      "Some records already reference another institute. No migration is allowed until conflicts are investigated."
    );
  }
};

const createBackup = async (models, inspection) => {
  validateInspection(inspection);

  fs.mkdirSync(BACKUP_DIRECTORY, {
    recursive: true,
  });

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const backupFile = path.join(
    BACKUP_DIRECTORY,
    `phase2c-ownership-${timestamp}.json`
  );

  const backup = {
    format: "EMS_PHASE2C_OWNERSHIP_BACKUP_V1",
    createdAt: new Date().toISOString(),
    databaseName: mongoose.connection.name,
    instituteId: TARGET_INSTITUTE_ID,
    expectedTotalDocuments: EXPECTED_TOTAL_DOCUMENTS,
    modelCount: models.length,
    collections: [],
  };

  for (const item of models) {
    console.log(`Backing up ownership: ${item.name}`);

    const documents = await item.Model.collection
      .find(
        {},
        {
          projection: {
            _id: 1,
            instituteId: 1,
          },
        }
      )
      .toArray();

    const records = documents.map((document) => ({
      id: String(document._id),
      hadInstituteId: Object.prototype.hasOwnProperty.call(
        document,
        "instituteId"
      ),
      instituteId:
        document.instituteId == null
          ? null
          : String(document.instituteId),
    }));

    backup.collections.push({
      model: item.name,
      collection: item.collection,
      count: records.length,
      records,
    });
  }

  const backedUpTotal = backup.collections.reduce(
    (sum, item) => sum + item.count,
    0
  );

  if (backedUpTotal !== EXPECTED_TOTAL_DOCUMENTS) {
    stop(
      `Backup count changed during backup. Expected ${EXPECTED_TOTAL_DOCUMENTS}; backed up ${backedUpTotal}.`
    );
  }

  fs.writeFileSync(
    backupFile,
    JSON.stringify(backup, null, 2),
    "utf8"
  );

  console.log("\nOWNERSHIP BACKUP CREATED:");
  console.log(path.relative(backendRoot, backupFile));
  console.log("Documents backed up:", backedUpTotal);
  console.log("This backup stores original instituteId values only.");

  return backupFile;
};

const readAndValidateBackup = (backupPath, models) => {
  if (!fs.existsSync(backupPath)) {
    stop(`Backup file not found: ${backupPath}`);
  }

  const backup = JSON.parse(
    fs.readFileSync(backupPath, "utf8")
  );

  if (
    backup.format !== "EMS_PHASE2C_OWNERSHIP_BACKUP_V1"
  ) {
    stop("Unrecognized backup format.");
  }

  if (backup.instituteId !== TARGET_INSTITUTE_ID) {
    stop("Backup belongs to a different target institute.");
  }

  if (backup.databaseName !== mongoose.connection.name) {
    stop("Backup database name does not match current database.");
  }

  if (backup.modelCount !== EXPECTED_MODEL_COUNT) {
    stop("Backup model count does not match the approved model count.");
  }

  if (backup.collections.length !== models.length) {
    stop("Backup collection count does not match current model list.");
  }

  const backupMap = new Map(
    backup.collections.map((item) => [item.model, item])
  );

  for (const item of models) {
    const saved = backupMap.get(item.name);

    if (!saved || saved.collection !== item.collection) {
      stop(`Backup collection mismatch for ${item.name}.`);
    }

    if (saved.count !== saved.records.length) {
      stop(`Backup record count is invalid for ${item.name}.`);
    }
  }

  return backup;
};

const validateBackupMatchesCurrentState = async (
  backup,
  models
) => {
  const backupMap = new Map(
    backup.collections.map((item) => [item.model, item])
  );

  for (const item of models) {
    const saved = backupMap.get(item.name);

    const current = await item.Model.collection
      .find(
        {},
        {
          projection: {
            _id: 1,
            instituteId: 1,
          },
        }
      )
      .toArray();

    if (current.length !== saved.count) {
      stop(
        `${item.name}: document count changed after backup.`
      );
    }

    const currentMap = new Map(
      current.map((doc) => [
        String(doc._id),
        doc.instituteId == null
          ? null
          : String(doc.instituteId),
      ])
    );

    for (const record of saved.records) {
      if (!currentMap.has(record.id)) {
        stop(
          `${item.name}: document ${record.id} is missing after backup.`
        );
      }

      const currentInstituteId = currentMap.get(record.id);

      if (
        record.instituteId !== currentInstituteId
      ) {
        stop(
          `${item.name}: ownership changed after backup for document ${record.id}.`
        );
      }
    }
  }
};

const applyMigration = async (models, backupPath) => {
  const confirmation = getArgument(
    "--confirm-institute-id="
  );

  if (confirmation !== TARGET_INSTITUTE_ID) {
    stop(
      "Apply requires --confirm-institute-id with the exact target ID."
    );
  }

  const backup = readAndValidateBackup(
    backupPath,
    models
  );

  await validateBackupMatchesCurrentState(
    backup,
    models
  );

  const inspection = await inspectModels(models);

  validateInspection(inspection);

  printInspection(inspection);

  console.log("\nStarting controlled ownership migration...");

  const targetObjectId = new mongoose.Types.ObjectId(
    TARGET_INSTITUTE_ID
  );

  let modifiedTotal = 0;

  for (const item of models) {
    const collection = item.Model.collection;

    const filter = {
      $or: [
        { instituteId: { $exists: false } },
        { instituteId: null },
      ],
    };

    const documents = await collection
      .find(filter, {
        projection: { _id: 1 },
      })
      .toArray();

    let collectionModified = 0;

    for (const batch of chunk(documents, BATCH_SIZE)) {
      if (batch.length === 0) continue;

      const operations = batch.map((doc) => ({
        updateOne: {
          filter: {
            _id: doc._id,
            $or: [
              { instituteId: { $exists: false } },
              { instituteId: null },
            ],
          },
          update: {
            $set: {
              instituteId: targetObjectId,
            },
          },
        },
      }));

      const result = await collection.bulkWrite(
        operations,
        { ordered: true }
      );

      collectionModified += result.modifiedCount;
      modifiedTotal += result.modifiedCount;
    }

    console.log(
      `[UPDATED] ${item.name}: ${collectionModified} documents`
    );
  }

  console.log("\nMIGRATION WRITE COMPLETED.");
  console.log("Documents modified:", modifiedTotal);
  console.log("Target institute:", TARGET_INSTITUTE_ID);
  console.log("Backup:", path.relative(backendRoot, backupPath));

  console.log(
    "\nRun --verify and the existing audit script next."
  );
};

const verifyMigration = async (models) => {
  const inspection = await inspectModels(models);

  printInspection(inspection);

  const failures = inspection.rows.filter(
    (row) =>
      row.missing > 0 ||
      row.conflicting > 0 ||
      row.total !== row.alreadyAssigned
  );

  if (inspection.total !== EXPECTED_TOTAL_DOCUMENTS) {
    stop("Verification total does not match expected document count.");
  }

  if (failures.length > 0) {
    console.table(failures);
    stop("Ownership verification failed.");
  }

  console.log("\nPASS — ALL RECORDS HAVE THE TARGET INSTITUTE ID.");
  console.log("No missing instituteId values.");
  console.log("No conflicting instituteId values.");
};

const rollbackMigration = async (models, backupPath) => {
  const backup = readAndValidateBackup(
    backupPath,
    models
  );

  const backupMap = new Map(
    backup.collections.map((item) => [item.model, item])
  );

  // First validate every collection before changing anything.
  for (const item of models) {
    const saved = backupMap.get(item.name);

    const currentCount = await item.Model.collection.countDocuments({});

    if (currentCount !== saved.count) {
      stop(
        `${item.name}: current document count differs from backup.`
      );
    }

    const unexpected = await item.Model.collection.countDocuments({
    instituteId: {
        $exists: true,
        $nin: [
        null,
        new mongoose.Types.ObjectId(TARGET_INSTITUTE_ID),
        ],
    },
    });

    if (unexpected > 0) {
      stop(
        `${item.name}: found ownership values other than the migration target.`
      );
    }

    const targetCount = await item.Model.collection.countDocuments({
      instituteId: new mongoose.Types.ObjectId(
        TARGET_INSTITUTE_ID
      ),
    });

    if (targetCount !== saved.count) {
      stop(
        `${item.name}: not all records have the migration target. Rollback stopped.`
      );
    }
  }

  console.log("\nAll rollback prechecks passed.");
  console.log("Restoring original instituteId values...");

  for (const item of models) {
    const saved = backupMap.get(item.name);
    const collection = item.Model.collection;

    for (const records of chunk(saved.records, BATCH_SIZE)) {
      const operations = records.map((record) => {
        const update = record.hadInstituteId
          ? {
              $set: {
                instituteId:
                  record.instituteId === null
                    ? null
                    : new mongoose.Types.ObjectId(
                        record.instituteId
                      ),
              },
            }
          : {
              $unset: {
                instituteId: "",
              },
            };

        return {
          updateOne: {
            filter: {
              _id: new mongoose.Types.ObjectId(record.id),
              instituteId: new mongoose.Types.ObjectId(
                TARGET_INSTITUTE_ID
              ),
            },
            update,
          },
        };
      });

      if (operations.length > 0) {
        await collection.bulkWrite(
          operations,
          { ordered: true }
        );
      }
    }

    console.log(`[RESTORED] ${item.name}`);
  }

  console.log("\nROLLBACK COMPLETED.");
  console.log(
    "Original instituteId field states restored from backup."
  );
  console.log(
    "Run the ownership audit again to verify rollback."
  );
};

const run = async () => {
  let platformConnection;

  try {
    const modes = [
      "--dry-run",
      "--backup",
      "--apply",
      "--verify",
      "--rollback",
    ].filter(hasFlag);

    if (modes.length !== 1) {
      stop(
        "Select exactly one mode: --dry-run, --backup, --apply, --verify, or --rollback."
      );
    }

    const mode = modes[0];

    printSection("EMS PHASE 2C OWNERSHIP MIGRATION");

    console.log("Mode:", mode);
    console.log("Target institute ID:", TARGET_INSTITUTE_ID);
    console.log("Expected documents:", EXPECTED_TOTAL_DOCUMENTS);
    console.log("Expected models:", EXPECTED_MODEL_COUNT);

    platformConnection = await connectDatabases();

    await validateTargetInstitute();

    const models = await loadModels();

    if (mode === "--dry-run") {
      const inspection = await inspectModels(models);

      printInspection(inspection);
      validateInspection(inspection);

      console.log("\nDRY RUN PASSED.");
      console.log("No database records were modified.");
      console.log("Next: create the ownership backup.");
    }

    if (mode === "--backup") {
      const inspection = await inspectModels(models);

      printInspection(inspection);

      const backupPath = await createBackup(
        models,
        inspection
      );

      console.log("\nBackup completed successfully.");
      console.log(
        "Do not run --apply until the backup file is safely retained."
      );
      console.log(
        "Use this exact relative path with --backup-file."
      );
      console.log(path.relative(backendRoot, backupPath));
    }

    if (mode === "--apply") {
      const backupPath = getBackupPath();

      await applyMigration(models, backupPath);
    }

    if (mode === "--verify") {
      await verifyMigration(models);
    }

    if (mode === "--rollback") {
      const backupPath = getBackupPath();

      await rollbackMigration(models, backupPath);
    }
  } catch (error) {
    console.error("\nPHASE 2C STOPPED:");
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
