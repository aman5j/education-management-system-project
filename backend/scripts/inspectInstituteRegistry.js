
/**
 * EMS — Institute Registry Diagnostic
 *
 * PURPOSE:
 * Inspect the central Institute registry and verify
 * its relationship with the application database.
 *
 * SAFETY:
 * - READ ONLY
 * - No record updates
 * - No record deletions
 * - No instituteId assignment
 * - No index modifications
 * - No credentials printed
 */

import dotenv from "dotenv";
import dns from "node:dns";
import mongoose from "mongoose";

import connectPlatformDB, {
  getPlatformConnection,
} from "../src/config/platformDb.js";

import getInstituteModel from "../src/models/Institute.js";

dotenv.config();

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const printSection = (title) => {
  console.log("\n==========================================");
  console.log(title);
  console.log("==========================================");
};

const run = async () => {
  let platformConnection;

  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing.");
    }

    if (!process.env.PLATFORM_MONGO_URI) {
      throw new Error("PLATFORM_MONGO_URI is missing.");
    }

    printSection("EMS INSTITUTE REGISTRY DIAGNOSTIC");

    // Connect to application database.
    await mongoose.connect(process.env.MONGO_URI);

    console.log(
      "Application database:",
      mongoose.connection.name
    );

    // Connect to platform database.
    platformConnection = await connectPlatformDB();

    console.log(
      "Platform database:",
      platformConnection.name
    );

    const Institute = getInstituteModel(
      getPlatformConnection()
    );

    printSection("1. DATABASE CONNECTION COMPARISON");

    console.log(
      "Application DB name:",
      mongoose.connection.name
    );

    console.log(
      "Platform DB name:",
      platformConnection.name
    );

    console.log(
      "Same database name:",
      mongoose.connection.name === platformConnection.name
    );

    printSection("2. INSTITUTE REGISTRY RECORDS");

    const institutes = await Institute.find({})
      .select(
        "_id name slug contactEmail phone databaseName domain status provisioningStatus provisionedAt createdAt updatedAt"
      )
      .lean();

    console.log("Total institute records:", institutes.length);

    for (const institute of institutes) {
      console.log("\n------------------------------------------");

      console.log("Institute ID:", String(institute._id));
      console.log("Name:", institute.name);
      console.log("Slug:", institute.slug);
      console.log("Database name:", institute.databaseName);
      console.log("Domain:", institute.domain || "(not configured)");
      console.log("Status:", institute.status);
      console.log(
        "Provisioning status:",
        institute.provisioningStatus
      );
      console.log("Provisioned at:", institute.provisionedAt);
      console.log("Created at:", institute.createdAt);
      console.log("Updated at:", institute.updatedAt);
    }

    printSection("3. REGISTRY STATUS SUMMARY");

    const statusSummary = await Institute.aggregate([
      {
        $group: {
          _id: {
            status: "$status",
            provisioningStatus: "$provisioningStatus",
          },
          count: { $sum: 1 },
        },
      },
    ]);

    console.table(
      statusSummary.map((item) => ({
        status: item._id.status,
        provisioningStatus: item._id.provisioningStatus,
        count: item.count,
      }))
    );

    printSection("4. APPLICATION COLLECTION CHECK");

    const collections = await mongoose.connection.db
      .listCollections({}, { nameOnly: true })
      .toArray();

    const names = collections.map((item) => item.name);

    const importantCollections = [
      "users",
      "students",
      "studentadmissions",
      "courses",
      "batches",
      "roles",
      "institutes",
      "platformusers",
    ];

    console.table(
      importantCollections.map((name) => ({
        collection: name,
        exists: names.includes(name),
      }))
    );

    printSection("5. FINAL RESULT");

    console.log("READ-ONLY DIAGNOSTIC COMPLETED.");
    console.log("No database records were modified.");

    if (institutes.length === 0) {
      console.log("ACTION REQUIRED: No Institute registry record exists.");
    } else {
      console.log(
        "NEXT: Verify which institute owns the existing application records."
      );
    }
  } catch (error) {
    console.error("\nREGISTRY DIAGNOSTIC FAILED:");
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
