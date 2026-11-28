
import dotenv from "dotenv";
import dns from "node:dns";
import { MongoClient } from "mongodb";
import assert from "node:assert/strict";

dotenv.config();

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const EXPECTED_DATABASE = "education_management_system";

const run = async () => {
  const uri = process.env.MONGO_URI;

  console.log("");
  console.log("============================================");
  console.log("LIVE MONGODB ATLAS — DRIVER CONNECTION TEST");
  console.log("READ-ONLY");
  console.log("============================================");

  if (!uri) {
    throw new Error("MONGO_URI is missing from backend/.env");
  }

  const parsedUri = new URL(uri);
  const databaseFromUri = decodeURIComponent(
    parsedUri.pathname.replace(/^\/+/, "")
  );

  assert.equal(
    parsedUri.protocol,
    "mongodb+srv:",
    "Expected a live MongoDB Atlas SRV connection string."
  );

  assert.equal(
    databaseFromUri,
    EXPECTED_DATABASE,
    `Expected database ${EXPECTED_DATABASE}, received ${databaseFromUri}`
  );

  console.log("Connection type: MongoDB Atlas SRV");
  console.log("Target database:", EXPECTED_DATABASE);
  console.log("Connection URI: loaded from backend/.env");
  console.log("Credentials: hidden");

  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 20000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 20000,
    maxPoolSize: 2,
    retryReads: true,
  });

  try {
    console.log("\n1. Connecting through the MongoDB Node.js driver...");

    await client.connect();

    console.log("PASS: MongoDB driver connected.");

    console.log("\n2. Running MongoDB ping command...");

    const db = client.db(EXPECTED_DATABASE);

    const pingResult = await db.command({ ping: 1 });

    assert.equal(pingResult.ok, 1);

    console.log("PASS: MongoDB ping successful.");

    console.log("\n3. Reading existing collection names...");

    const collections = await db
      .listCollections({}, { nameOnly: true })
      .toArray();

    const tenantCollections = collections.filter((item) =>
      item.name.startsWith("inst_")
    );

    console.log("PASS: Collection listing successful.");
    console.log("Database:", EXPECTED_DATABASE);
    console.log("Total existing collections:", collections.length);
    console.log("Tenant-prefixed collections:", tenantCollections.length);

    console.log("\n============================================");
    console.log("ATLAS DRIVER TEST SUMMARY");
    console.log("============================================");
    console.log("MongoDB connection: PASS");
    console.log("MongoDB ping: PASS");
    console.log("Database verification: PASS");
    console.log("Collection listing: PASS");
    console.log("Database writes: 0");
    console.log("Collections created: 0");
    console.log("Collections deleted: 0");
    console.log("============================================");
  } catch (error) {
    console.error("\nATLAS DRIVER TEST FAILED");
    console.error("Error name:", error.name);
    console.error("Error code:", error.code || "not provided");
    console.error("Error code name:", error.codeName || "not provided");

    console.error(
      "Error labels:",
      [...(error.errorLabels || [])].join(", ") || "none"
    );

    // Never print the URI or credentials.
    const safeMessage = String(error.message || "Unknown error")
      .split(uri)
      .join("[REDACTED MONGO URI]");

    console.error("Error message:", safeMessage);

    if (error.cause) {
      console.error(
        "Underlying cause:",
        error.cause.code || error.cause.message || "not provided"
      );
    }

    process.exitCode = 1;
  } finally {
    await client.close().catch(() => {});
    console.log("\nMongoDB client closed.");
  }
};

run().catch((error) => {
  console.error("TEST SCRIPT FAILED:", error.message);
  process.exitCode = 1;
});
