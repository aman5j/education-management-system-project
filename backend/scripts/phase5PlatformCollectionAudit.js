
import dotenv from "dotenv";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);
dotenv.config();

const COLLECTIONS_TO_CHECK = [
  "superadmins",
  "platformusers",
  "institutes",
  "domains",
  "plans",
  "subscriptions",
  "provisioninglogs",
  "platformauditlogs",
  "platformsettings",
];

const runAudit = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const db = mongoose.connection.db;

  console.log("\n==========================================");
  console.log("PHASE 5.1.2 — PLATFORM COLLECTION AUDIT");
  console.log("MODE: READ ONLY");
  console.log("==========================================");

  console.log(`Database: ${db.databaseName}`);

  const existingCollections = await db
    .listCollections({}, { nameOnly: true })
    .toArray();

  const existingNames = new Set(
    existingCollections.map((item) => item.name)
  );

  console.log("\nCollection verification:\n");

  for (const name of COLLECTIONS_TO_CHECK) {
    if (!existingNames.has(name)) {
      console.log(`${name}: NOT FOUND`);
      continue;
    }

    const count = await db
      .collection(name)
      .countDocuments();

    console.log(`${name}: FOUND | Documents: ${count}`);
  }

  console.log("\n==========================================");
  console.log("AUDIT COMPLETED — NO DATABASE CHANGES");
  console.log("==========================================\n");
};

try {
  await runAudit();
} catch (error) {
  console.error("\nPlatform collection audit failed:");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
