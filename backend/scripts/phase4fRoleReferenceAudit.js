
import dns from "node:dns";

// DNS override is scoped to this standalone read-only audit.
dns.setServers(["1.1.1.1", "8.8.8.8"]);
await import("dotenv/config");
const { default: mongoose } = await import("mongoose");

async function main() {
  const uri = process.env.MONGO_URI;

  if (!uri) {
    throw new Error("MONGO_URI is missing. Check backend/.env.");
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000,
  });

  const db = mongoose.connection.db;
  const collectionNames = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map(
      (item) => item.name
    )
  );

  console.log("====================================================");
  console.log("PHASE 4F.4 — ROLE REFERENCE AUDIT");
  console.log("MODE: READ ONLY");
  console.log(`Database: ${db.databaseName}`);
  console.log("No documents or indexes will be changed.");
  console.log("====================================================");

  if (!collectionNames.has("roles")) {
    throw new Error("Required collection 'roles' does not exist.");
  }

  if (!collectionNames.has("users")) {
    throw new Error("Required collection 'users' does not exist.");
  }

  const users = db.collection("users");
  const roles = db.collection("roles");

  console.log("\n1. USER ACCOUNT ROLE COUNTS");

  const userRoleCounts = await users.aggregate([
    {
      $project: {
        userRole: { $ifNull: ["$role", "<MISSING>"] },
        instituteIdType: { $type: "$instituteId" },
        assignedRoleType: { $type: "$assignedRole" },
      },
    },
    {
      $group: {
        _id: {
          userRole: "$userRole",
          instituteIdType: "$instituteIdType",
          assignedRoleType: "$assignedRoleType",
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { "_id.userRole": 1 } },
  ]).toArray();

  for (const row of userRoleCounts) {
    console.log(
      JSON.stringify({
        userRole: row._id.userRole,
        instituteIdType: row._id.instituteIdType,
        assignedRoleType: row._id.assignedRoleType,
        count: row.count,
      })
    );
  }

  console.log("\n2. ROLE DOCUMENT ASSIGNMENT COUNTS");

  const roleAssignmentCounts = await roles.aggregate([
    {
      $lookup: {
        from: "users",
        let: {
          roleId: "$_id",
          roleInstituteId: "$instituteId",
        },
        pipeline: [
          {
            $match: {
              $expr: {
                $eq: ["$assignedRole", "$$roleId"],
              },
            },
          },
          {
            $project: {
              // Correctly expose the account type for classification.
              userRole: "$role",
              userInstituteId: "$instituteId",
              userInstituteIdType: { $type: "$instituteId" },
            },
          },
        ],
        as: "assignedUsers",
      },
    },
    {
      $project: {
        name: { $ifNull: ["$name", "<MISSING_NAME>"] },
        roleType: { $ifNull: ["$roleType", "<MISSING>"] },
        isSystem: { $ifNull: ["$isSystem", "<MISSING>"] },
        isActive: "$isActive",
        instituteIdType: { $type: "$instituteId" },
        assignedUserCount: { $size: "$assignedUsers" },
        assignedAdminCount: {
          $size: {
            $filter: {
              input: "$assignedUsers",
              as: "user",
              cond: { $eq: ["$$user.userRole", "admin"] },
            },
          },
        },
        assignedStaffCount: {
          $size: {
            $filter: {
              input: "$assignedUsers",
              as: "user",
              cond: { $eq: ["$$user.userRole", "staff"] },
            },
          },
        },
        assignedStudentCount: {
          $size: {
            $filter: {
              input: "$assignedUsers",
              as: "user",
              cond: { $eq: ["$$user.userRole", "student"] },
            },
          },
        },
        assignedWebsiteEditorCount: {
          $size: {
            $filter: {
              input: "$assignedUsers",
              as: "user",
              cond: { $eq: ["$$user.userRole", "website_editor"] },
            },
          },
        },
        sameInstituteAssignmentCount: {
          $size: {
            $filter: {
              input: "$assignedUsers",
              as: "user",
              cond: {
                $eq: ["$$user.userInstituteId", "$instituteId"],
              },
            },
          },
        },
      },
    },
    { $sort: { name: 1 } },
  ]).toArray();

  if (roleAssignmentCounts.length === 0) {
    console.log("No role documents found.");
  }

  for (const row of roleAssignmentCounts) {
    console.log(JSON.stringify(row));
  }

  console.log("\n3. ORPHANED ASSIGNED ROLE REFERENCES");

  const orphanedReferences = await users.aggregate([
    {
      $match: {
        assignedRole: { $type: "objectId" },
      },
    },
    {
      $lookup: {
        from: "roles",
        localField: "assignedRole",
        foreignField: "_id",
        as: "matchedRole",
      },
    },
    {
      $match: {
        matchedRole: { $eq: [] },
      },
    },
    {
      $group: {
        _id: {
          userRole: { $ifNull: ["$role", "<MISSING>"] },
          instituteIdType: { $type: "$instituteId" },
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { "_id.userRole": 1 } },
  ]).toArray();

  if (orphanedReferences.length === 0) {
    console.log("PASS: No orphaned assignedRole references found.");
  } else {
    for (const row of orphanedReferences) {
      console.log(
        JSON.stringify({
          userRole: row._id.userRole,
          instituteIdType: row._id.instituteIdType,
          orphanedCount: row.count,
        })
      );
    }
  }

  console.log("\n4. CROSS-INSTITUTE ASSIGNED ROLE REFERENCES");

  const crossInstituteReferences = await users.aggregate([
    {
      $match: {
        assignedRole: { $type: "objectId" },
      },
    },
    {
      $lookup: {
        from: "roles",
        localField: "assignedRole",
        foreignField: "_id",
        as: "matchedRole",
      },
    },
    { $unwind: "$matchedRole" },
    {
      $match: {
        $expr: {
          $ne: ["$instituteId", "$matchedRole.instituteId"],
        },
      },
    },
    {
      $group: {
        _id: {
          userRole: { $ifNull: ["$role", "<MISSING>"] },
          userInstituteIdType: { $type: "$instituteId" },
          roleInstituteIdType: { $type: "$matchedRole.instituteId" },
        },
        count: { $sum: 1 },
      },
    },
  ]).toArray();

  if (crossInstituteReferences.length === 0) {
    console.log("PASS: No cross-institute assignedRole references found.");
  } else {
    for (const row of crossInstituteReferences) {
      console.log(
        JSON.stringify({
          userRole: row._id.userRole,
          userInstituteIdType: row._id.userInstituteIdType,
          roleInstituteIdType: row._id.roleInstituteIdType,
          count: row.count,
        })
      );
    }
  }

  console.log("\n5. ROLE COLLECTION SUMMARY");

  const [totalRoles, totalUsers, usersWithAssignedRole] =
    await Promise.all([
      roles.countDocuments(),
      users.countDocuments(),
      users.countDocuments({
        assignedRole: { $type: "objectId" },
      }),
    ]);

  console.log(
    JSON.stringify({
      totalRoles,
      totalUsers,
      usersWithAssignedRole,
    })
  );

  console.log("\n====================================================");
  console.log("ROLE REFERENCE AUDIT COMPLETED — READ ONLY");
  console.log("No user or role documents were modified.");
  console.log("No indexes were created or dropped.");
  console.log("====================================================");
}

main()
  .catch((error) => {
    console.error("\nROLE AUDIT FAILED:");
    console.error(error?.stack || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
