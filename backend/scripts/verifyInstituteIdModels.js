/**
 * Verifies instituteId schema paths on all 50 approved model exports.
 * Run from backend:
 *   node scripts/verifyInstituteIdModels.js
 *
 * This imports model definitions only. It does not connect to MongoDB.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const modelsDirectory = path.resolve(__dirname, "../src/models");

const MODEL_NAMES = ['AlertNotice', 'AlertNoticeDismissal', 'Assignment', 'AssignmentEvaluation', 'AssignmentSubmission', 'AssignmentSubmissionVersion', 'Attendance', 'Batch', 'Category', 'Certificate', 'Course', 'CourseEnquiry', 'Exam', 'ExamAccessRequest', 'ExamResult', 'Expense', 'HallTicket', 'InstituteLogo', 'InstituteSettings', 'LeaveRequest', 'Note', 'Notification', 'Payment', 'PracticeAttempt', 'PracticeTest', 'Role', 'Student', 'StudentAdmission', 'Subject', 'SupportCounter', 'SupportMessage', 'SupportTicket', 'User', 'WebsiteBannerImage', 'WebsiteBannerSettings', 'WebsiteCareerSettings', 'WebsiteCategoryHighlightSettings', 'WebsiteCertificateSectionSettings', 'WebsiteContactSettings', 'WebsiteCourseCategorySettings', 'WebsiteFooterSettings', 'WebsiteFreeVideoSettings', 'WebsiteHeaderSettings', 'WebsiteMenuSettings', 'WebsitePartnerSettings', 'WebsitePlacementSettings', 'WebsiteStudyResourceSettings', 'WebsiteTeamSettings', 'WebsiteTestimonialSettings', 'WebsiteTrendingCourseSettings'];

const failures = [];

for (const modelName of MODEL_NAMES) {
  try {
    const moduleUrl = new URL(
      `../src/models/${modelName}.js`,
      import.meta.url
    );
    const imported = await import(moduleUrl.href);
    const model = imported.default;

    if (!model?.schema) {
      failures.push(`${modelName}: default export is not a Mongoose model`);
      continue;
    }

    const instituteIdPath = model.schema.path("instituteId");

    if (!instituteIdPath) {
      failures.push(`${modelName}: instituteId path is missing`);
      continue;
    }

    if (instituteIdPath.instance !== "ObjectId") {
      failures.push(
        `${modelName}: expected ObjectId, got ${instituteIdPath.instance}`
      );
      continue;
    }

    console.log(`[PASS] ${modelName}.instituteId -> ObjectId`);
  } catch (error) {
    failures.push(`${modelName}: import/verification failed: ${error.message}`);
  }
}

console.log("\n----------------------------------------");
console.log(`Checked: ${MODEL_NAMES.length} institute-owned models`);
console.log(`Failed: ${failures.length}`);

if (failures.length) {
  console.error("\nVerification failures:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log("PASS â€” all 50 model schemas expose instituteId as ObjectId.");
  console.log("Platform models Institute and PlatformUser were not imported or modified.");
}
