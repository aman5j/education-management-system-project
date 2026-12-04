
import dotenv from "dotenv";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

dotenv.config();
mongoose.set("autoIndex", false);

const runAudit = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const [
    { default: getInstituteModel },
    { default: User },
  ] = await Promise.all([
    import("../src/models/Institute.js"),
    import("../src/models/User.js"),
  ]);

  const Institute = getInstituteModel(mongoose.connection);

  console.log("\n================================================");
  console.log("PHASE 5.2.3 — INSTITUTE ADMIN OWNERSHIP AUDIT");
  console.log("MODE: READ ONLY");
  console.log("================================================");

  console.log(`Database: ${mongoose.connection.name}`);

  const institutes = await Institute.find({})
    .select("_id name slug status provisioningStatus")
    .sort({ createdAt: 1 })
    .lean();

  const validInstituteIds = new Set(
    institutes.map((item) => String(item._id))
  );

  console.log(`\nTotal registered institutes: ${institutes.length}`);

  const instituteReports = [];

  for (const institute of institutes) {
    const instituteId = institute._id;

    const [totalAdmins, activeAdmins, suspendedAdmins] =
      await Promise.all([
        User.countDocuments({
          instituteId,
          role: "admin",
        }),

        User.countDocuments({
          instituteId,
          role: "admin",
          status: "active",
        }),

        User.countDocuments({
          instituteId,
          role: "admin",
          status: "suspended",
        }),
      ]);

    instituteReports.push({
      instituteId: String(instituteId),
      instituteName: institute.name,
      instituteStatus: institute.status,
      provisioningStatus: institute.provisioningStatus,
      totalAdmins,
      activeAdmins,
      suspendedAdmins,
      adminReadiness:
        activeAdmins > 0 ? "PASS" : "BLOCKED",
    });
  }

  console.log("\n1. ADMIN ACCOUNTS BY INSTITUTE");
  console.table(instituteReports);

  const [
    totalUsers,
    usersWithInstitute,
    usersMissingInstitute,
    adminUsers,
    activeAdminUsers,
    suspendedAdminUsers,
  ] = await Promise.all([
    User.countDocuments(),

    User.countDocuments({
      instituteId: { $exists: true, $ne: null },
    }),

    User.countDocuments({
      $or: [
        { instituteId: { $exists: false } },
        { instituteId: null },
      ],
    }),

    User.countDocuments({ role: "admin" }),

    User.countDocuments({
      role: "admin",
      status: "active",
    }),

    User.countDocuments({
      role: "admin",
      status: "suspended",
    }),
  ]);

  console.log("\n2. USER OWNERSHIP SUMMARY");
  console.log({
    totalUsers,
    usersWithInstitute,
    usersMissingInstitute,
    adminUsers,
    activeAdminUsers,
    suspendedAdminUsers,
  });

  const distinctInstituteIds = await User.distinct(
    "instituteId",
    {
      instituteId: { $exists: true, $ne: null },
    }
  );

  const unknownInstituteIds = distinctInstituteIds
    .map((id) => String(id))
    .filter((id) => !validInstituteIds.has(id));

  const unknownInstituteUsers =
    unknownInstituteIds.length > 0
      ? await User.countDocuments({
          instituteId: {
            $in: unknownInstituteIds.map(
              (id) => new mongoose.Types.ObjectId(id)
            ),
          },
        })
      : 0;

  console.log("\n3. UNKNOWN INSTITUTE OWNERSHIP");
  console.log({
    unknownInstituteIdCount: unknownInstituteIds.length,
    usersAssignedToUnknownInstitutes: unknownInstituteUsers,
    unknownInstituteIds,
  });

  console.log("\n4. ADMIN READINESS SUMMARY");

  const institutesWithoutActiveAdmin =
    instituteReports.filter(
      (item) => item.activeAdmins === 0
    );

  console.table(
    institutesWithoutActiveAdmin.map((item) => ({
      instituteName: item.instituteName,
      instituteId: item.instituteId,
      instituteStatus: item.instituteStatus,
      provisioningStatus: item.provisioningStatus,
      issue: "No active Admin account",
    }))
  );

  console.log("\n================================================");
  console.log("PHASE 5.2.3 AUDIT SUMMARY");
  console.log("================================================");

  console.log({
    registeredInstitutes: institutes.length,
    institutesWithActiveAdmin:
      instituteReports.filter(
        (item) => item.activeAdmins > 0
      ).length,
    institutesWithoutActiveAdmin:
      institutesWithoutActiveAdmin.length,
    usersMissingInstituteId,
    unknownInstituteUsers,
    mode: "READ ONLY",
  });

  const ownershipPass =
    usersMissingInstitute === 0 &&
    unknownInstituteUsers === 0;

  console.log(
    `User ownership metadata: ${
      ownershipPass ? "PASS" : "BLOCKED"
    }`
  );

  console.log(
    "\nNOTE: This audit verifies account ownership metadata only."
  );
  console.log(
    "It does not prove API-level cross-institute isolation."
  );
  console.log("NO DATABASE CHANGES.");
};

try {
  await runAudit();
} catch (error) {
  console.error("\nPhase 5.2.3 audit failed:");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
