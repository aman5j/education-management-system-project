
/**
 * EMS — Institute Ownership Audit
 *
 * PURPOSE:
 *   Audit ownership metadata across all 50 institute-owned models.
 *
 * RUN FROM backend:
 *   node scripts/auditInstituteOwnership.js
 *
 * SAFETY:
 *   - READ ONLY.
 *   - Does not create, update, or delete MongoDB records.
 *   - Does not modify indexes.
 *   - Does not assign instituteId automatically.
 *   - Checks the central platform Institute registry.
 *   - Does not print student names, emails, or passwords.
 */

import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";
import dns from "dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);



import connectPlatformDB, {
  getPlatformConnection,
} from "../src/config/platformDb.js";

import getInstituteModel from "../src/models/Institute.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const modelsDirectory = path.resolve(
  __dirname,
  "../src/models"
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

const printSection = (title) => {
  console.log("\n");
  console.log("==================================================");
  console.log(title);
  console.log("==================================================");
};

const safeCount = async (model, filter = {}) => {
  try {
    return await model.countDocuments(filter);
  } catch (error) {
    throw new Error(
      `${model.modelName} count failed: ${error.message}`
    );
  }
};

const runAudit = async () => {
  let platformConnection;

  try {
    printSection("EMS INSTITUTE OWNERSHIP AUDIT");

    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from backend .env.");
    }

    if (!process.env.PLATFORM_MONGO_URI) {
      throw new Error(
        "PLATFORM_MONGO_URI is missing from backend .env."
      );
    }

    if (MODEL_NAMES.length !== EXPECTED_MODEL_COUNT) {
      throw new Error(
        `Expected ${EXPECTED_MODEL_COUNT} models, found ${MODEL_NAMES.length}.`
      );
    }

    console.log("Connecting to application database...");

    await mongoose.connect(process.env.MONGO_URI);

    console.log(
      `Application DB connected: ${mongoose.connection.name}`
    );

    console.log("Connecting to platform database...");

    platformConnection = await connectPlatformDB();

    console.log(
      `Platform DB connected: ${platformConnection.name}`
    );

    const Institute = getInstituteModel(
      getPlatformConnection()
    );

    // --------------------------------------------------
    // PLATFORM INSTITUTE REGISTRY
    // --------------------------------------------------

    printSection("1. PLATFORM INSTITUTE REGISTRY");

    const [
      totalInstitutes,
      activeInstitutes,
      suspendedInstitutes,
      deactivatedInstitutes,
      pendingProvisioning,
      readyProvisioning,
      failedProvisioning,
    ] = await Promise.all([
      Institute.countDocuments(),
      Institute.countDocuments({ status: "active" }),
      Institute.countDocuments({ status: "suspended" }),
      Institute.countDocuments({ status: "deactivated" }),
      Institute.countDocuments({
        provisioningStatus: {
          $in: ["pending", "provisioning"],
        },
      }),
      Institute.countDocuments({
        provisioningStatus: "ready",
      }),
      Institute.countDocuments({
        provisioningStatus: "failed",
      }),
    ]);

    const instituteRecords = await Institute.find({})
      .select("_id status provisioningStatus")
      .lean();

    const validInstituteIds = new Set(
      instituteRecords.map((item) => String(item._id))
    );

    console.log(`Total institutes: ${totalInstitutes}`);
    console.log(`Active: ${activeInstitutes}`);
    console.log(`Suspended: ${suspendedInstitutes}`);
    console.log(`Deactivated: ${deactivatedInstitutes}`);
    console.log(`Pending/provisioning: ${pendingProvisioning}`);
    console.log(`Ready: ${readyProvisioning}`);
    console.log(`Failed provisioning: ${failedProvisioning}`);

    // --------------------------------------------------
    // MODEL OWNERSHIP AUDIT
    // --------------------------------------------------

    printSection("2. INSTITUTE-OWNED MODEL AUDIT");

    const rows = [];
    const modelErrors = [];

    for (const modelName of MODEL_NAMES) {
      try {
        const modelUrl = pathToFileURL(
          path.join(modelsDirectory, `${modelName}.js`)
        ).href;

        const imported = await import(modelUrl);
        const Model = imported.default;

        if (!Model?.schema || !Model?.countDocuments) {
          throw new Error(
            "Default export is not a valid Mongoose model."
          );
        }

        const ownershipPath = Model.schema.path("instituteId");

        if (!ownershipPath) {
          throw new Error(
            "instituteId schema path is missing."
          );
        }

        if (ownershipPath.instance !== "ObjectId") {
          throw new Error(
            `Expected ObjectId; found ${ownershipPath.instance}.`
          );
        }

        const missingFilter = {
          $or: [
            { instituteId: { $exists: false } },
            { instituteId: null },
          ],
        };

        const [
          total,
          missing,
          assigned,
          distinctInstituteIds,
        ] = await Promise.all([
          safeCount(Model),
          safeCount(Model, missingFilter),
          safeCount(Model, {
            instituteId: { $exists: true, $ne: null },
          }),
          Model.distinct("instituteId", {
            instituteId: { $exists: true, $ne: null },
          }),
        ]);

        const unknownIds = distinctInstituteIds.filter(
          (id) => !validInstituteIds.has(String(id))
        );

        const unknownDocuments =
          unknownIds.length > 0
            ? await safeCount(Model, {
                instituteId: { $in: unknownIds },
              })
            : 0;

        rows.push({
          model: modelName,
          collection: Model.collection.collectionName,
          total,
          assigned,
          missing,
          unknownInstituteIds: unknownIds.length,
          recordsWithUnknownInstitute: unknownDocuments,
          schema: "PASS",
        });
      } catch (error) {
        modelErrors.push({
          model: modelName,
          error: error.message,
        });
      }
    }

    console.table(rows);

    // --------------------------------------------------
    // SUMMARY
    // --------------------------------------------------

    printSection("3. OWNERSHIP SUMMARY");

    const totals = rows.reduce(
      (result, row) => {
        result.total += row.total;
        result.assigned += row.assigned;
        result.missing += row.missing;
        result.unknown += row.recordsWithUnknownInstitute;

        return result;
      },
      {
        total: 0,
        assigned: 0,
        missing: 0,
        unknown: 0,
      }
    );

    console.log(`Models expected: ${EXPECTED_MODEL_COUNT}`);
    console.log(`Models successfully audited: ${rows.length}`);
    console.log(`Model errors: ${modelErrors.length}`);

    console.log("\nAcross all audited collections:");
    console.log(`Total documents: ${totals.total}`);
    console.log(`Documents with instituteId: ${totals.assigned}`);
    console.log(`Documents with missing/null instituteId: ${totals.missing}`);
    console.log(
      `Documents referencing unknown institutes: ${totals.unknown}`
    );

    // --------------------------------------------------
    // USER ACCOUNT OWNERSHIP BREAKDOWN
    // --------------------------------------------------

    printSection("4. USER ACCOUNT OWNERSHIP");

    const UserRow = rows.find(
      (row) => row.model === "User"
    );

    if (UserRow) {
      const UserModule = await import(
        pathToFileURL(
          path.join(modelsDirectory, "User.js")
        ).href
      );

      const User = UserModule.default;

      const userRoleSummary = await User.aggregate([
        {
          $group: {
            _id: {
              role: "$role",
              ownership: {
                $cond: [
                  {
                    $and: [
                      { $ne: ["$instituteId", null] },
                      { $ne: [{ $type: "$instituteId" }, "missing"] },
                    ],
                  },
                  "assigned",
                  "missing",
                ],
              },
            },
            count: { $sum: 1 },
          },
        },
        {
          $sort: {
            "_id.role": 1,
            "_id.ownership": 1,
          },
        },
      ]);

      console.table(
        userRoleSummary.map((item) => ({
          role: item._id.role,
          ownership: item._id.ownership,
          count: item.count,
        }))
      );
    } else {
      console.log("User model audit failed; breakdown unavailable.");
    }

    // --------------------------------------------------
    // ERRORS
    // --------------------------------------------------

    printSection("5. AUDIT ERRORS");

    if (modelErrors.length === 0) {
      console.log("No model audit errors.");
    } else {
      for (const item of modelErrors) {
        console.error(
          `[FAIL] ${item.model}: ${item.error}`
        );
      }
    }

    // --------------------------------------------------
    // SAFETY RESULT
    // --------------------------------------------------

    printSection("6. AUDIT RESULT");

    console.log("READ-ONLY AUDIT COMPLETED.");
    console.log("No database records were modified.");
    console.log("No instituteId values were assigned.");
    console.log("No indexes were changed.");

    if (modelErrors.length > 0) {
      console.log(
        "\nRESULT: INCOMPLETE — resolve model audit errors first."
      );
      process.exitCode = 1;
    } else if (totals.missing > 0 || totals.unknown > 0) {
      console.log(
        "\nRESULT: OWNERSHIP MAPPING REQUIRED."
      );
      console.log(
        "Do not enable strict institute filtering until ownership is verified."
      );
    } else {
      console.log(
        "\nRESULT: ALL AUDITED RECORDS HAVE REGISTERED INSTITUTE REFERENCES."
      );
      console.log(
        "Continue with authentication-context verification and regression tests."
      );
    }
  } finally {
    if (platformConnection) {
      await platformConnection.close();
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

runAudit().catch((error) => {
  console.error("\nINSTITUTE OWNERSHIP AUDIT FAILED:");
  console.error(error.message);
  process.exitCode = 1;
});
