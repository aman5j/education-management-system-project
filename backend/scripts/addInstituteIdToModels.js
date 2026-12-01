/**
 * EMS Institute Ownership â€” Phase 0 schema metadata patch
 *
 * Run from backend:
 *   node scripts/addInstituteIdToModels.js          (dry-run)
 *   node scripts/addInstituteIdToModels.js --apply   (writes changes)
 *
 * - Targets the 50 approved institute-owned models only.
 * - Excludes Institute.js and PlatformUser.js.
 * - Adds an optional ObjectId `instituteId` path to each ROOT model schema.
 * - Does not add indexes, change controllers, migrate records, or connect to MongoDB.
 * - Creates timestamped backups before writing.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, "..");
const modelsDirectory = path.join(backendRoot, "src", "models");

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

const EXPECTED_COUNT = 50;
const APPLY = process.argv.includes("--apply");

if (MODEL_NAMES.length !== EXPECTED_COUNT) {
  throw new Error(
    `Safety check failed: expected ${EXPECTED_COUNT} model names, got ${MODEL_NAMES.length}.`
  );
}

const buildUpdatedSource = (source, modelName, filePath) => {
  // Existing schema path means this file must not be modified again.
  if (/\binstituteId\s*:/.test(source)) {
    return { status: "already-present", source };
  }

  // Find the model registration and its ROOT schema variable.
  // Nested sub-schemas are intentionally not modified.
  const registrationRegex =
    /(?:mongoose|connection)\.model\s*\(\s*["'`]([^"'`]+)["'`]\s*,\s*([A-Za-z_$][\w$]*)/g;

  const registrations = [...source.matchAll(registrationRegex)];

  if (registrations.length !== 1) {
    throw new Error(
      `${filePath}: expected exactly one mongoose.model registration; found ${registrations.length}.`
    );
  }

  const [registration] = registrations;
  const registeredModelName = registration[1];
  const schemaVariable = registration[2];

  if (registeredModelName !== modelName) {
    throw new Error(
      `${filePath}: expected model registration "${modelName}", found "${registeredModelName}".`
    );
  }

  const schemaDeclarationRegex = new RegExp(
    String.raw`(?:const|let)\s+${schemaVariable}\s*=\s*new\s+mongoose\.Schema\s*\(`
  );

  if (!schemaDeclarationRegex.test(source)) {
    throw new Error(
      `${filePath}: root schema variable "${schemaVariable}" was not declared with new mongoose.Schema(...).`
    );
  }

  if (!/import\s+mongoose\s+from\s+["']mongoose["']/.test(source)) {
    throw new Error(
      `${filePath}: mongoose default import not found; refusing automatic modification.`
    );
  }

  const insertAt = registration.index;

  const ownershipBlock = [
    "",
    "// ==========================================",
    "// Institute ownership metadata",
    "// Added by EMS Institute Ownership Phase",
    "// ==========================================",
    `${schemaVariable}.add({`,
    "  instituteId: {",
    "    type: mongoose.Schema.Types.ObjectId,",
    "    default: null,",
    "  },",
    "});",
    "",
  ].join("\n");

  const updated =
    source.slice(0, insertAt) +
    ownershipBlock +
    source.slice(insertAt);

  return { status: "updated", source: updated };
};

const plan = [];

for (const modelName of MODEL_NAMES) {
  const filePath = path.join(modelsDirectory, `${modelName}.js`);

  if (!fs.existsSync(filePath)) {
    throw new Error(
      `Safety stop: expected model file does not exist: ${filePath}`
    );
  }

  const original = fs.readFileSync(filePath, "utf8");
  const result = buildUpdatedSource(
    original,
    modelName,
    `src/models/${modelName}.js`
  );

  plan.push({
    modelName,
    filePath,
    original,
    updated: result.source,
    status: result.status,
  });
}

const toUpdate = plan.filter((item) => item.status === "updated");
const alreadyPresent = plan.filter(
  (item) => item.status === "already-present"
);

console.log("\nEMS Institute Ownership â€” Schema Update");
console.log("----------------------------------------");
console.log(`Approved institute-owned models: ${MODEL_NAMES.length}`);
console.log(`Will be updated: ${toUpdate.length}`);
console.log(`Already contain instituteId: ${alreadyPresent.length}`);
console.log("Excluded platform models: Institute.js, PlatformUser.js");
console.log("\nPlanned model files:");

for (const item of plan) {
  console.log(`  [${item.status}] ${item.modelName}.js`);
}

if (!APPLY) {
  console.log("\nDRY RUN ONLY â€” no files were changed.");
  console.log("Review the list, then run with --apply to write changes.");
  process.exit(0);
}

if (toUpdate.length === 0) {
  console.log("\nNothing to update. All target models already contain instituteId.");
  process.exit(0);
}

// Back up all files before changing any file.
const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupDirectory = path.join(
  backendRoot,
  ".phase-instituteid-backups",
  timestamp
);

fs.mkdirSync(backupDirectory, { recursive: true });

for (const item of toUpdate) {
  fs.copyFileSync(
    item.filePath,
    path.join(backupDirectory, `${item.modelName}.js`)
  );
}

const written = [];

try {
  for (const item of toUpdate) {
    fs.writeFileSync(item.filePath, item.updated, "utf8");
    written.push(item);
  }
} catch (error) {
  // Roll back files already written during this run.
  for (const item of written.reverse()) {
    fs.copyFileSync(
      path.join(backupDirectory, `${item.modelName}.js`),
      item.filePath
    );
  }

  throw new Error(
    `Write failed. Previously written files were restored from ${backupDirectory}. Original error: ${error.message}`
  );
}

console.log("\nSUCCESS â€” instituteId schema path added.");
console.log(`Updated files: ${written.length}`);
console.log(`Backups: ${path.relative(backendRoot, backupDirectory)}`);
console.log("\nNo MongoDB data or indexes were changed.");
console.log("Run the verification script before proceeding.");
