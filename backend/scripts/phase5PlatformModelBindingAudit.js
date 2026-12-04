
import dotenv from "dotenv";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);
dotenv.config();

// Prevent automatic index creation during this read-only audit.
mongoose.set("autoIndex", false);

const EXPECTED_COLLECTION = "superadmins";
const EXPECTED_EMAIL = (
  process.env.PLATFORM_ADMIN_EMAIL || ""
).trim().toLowerCase();

const runAudit = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const connection = mongoose.connection;

  const { default: getPlatformUserModel } = await import(
    "../src/models/PlatformUser.js"
  );

  const PlatformUser = getPlatformUserModel(connection);
  const actualCollection = PlatformUser.collection.name;

  console.log("\n==========================================");
  console.log("PHASE 5.1.5 — PLATFORM MODEL BINDING AUDIT");
  console.log("MODE: READ ONLY");
  console.log("==========================================");
  console.log(`Database: ${connection.name}`);
  console.log(`Expected collection: ${EXPECTED_COLLECTION}`);
  console.log(`Actual model collection: ${actualCollection}`);

  const collectionMatch =
    actualCollection === EXPECTED_COLLECTION;

  console.log(
    `Collection mapping: ${collectionMatch ? "PASS" : "FAIL"}`
  );

  if (!collectionMatch) {
    throw new Error(
      "PlatformUser model is not mapped to superadmins."
    );
  }

  // Use the native collection for read-only verification.
  const collection = connection.db.collection(actualCollection);

  const count = await collection.countDocuments({});

  const filter = EXPECTED_EMAIL
    ? { email: EXPECTED_EMAIL }
    : { role: "super_admin" };

  const user = await collection.findOne(filter, {
    projection: {
      _id: 1,
      name: 1,
      email: 1,
      role: 1,
      status: 1,
      password: 0,
      passwordHash: 0,
      refreshToken: 0,
      refreshTokenHash: 0,
    },
  });

  console.log(`Superadmins document count: ${count}`);
  console.log(
    `Configured email matched: ${EXPECTED_EMAIL ? "YES" : "NO EMAIL CONFIGURED"}`
  );
  console.log(`Super Admin record found: ${Boolean(user)}`);

  if (user) {
    console.log("\nSafe account details:");
    console.log(
      JSON.stringify(
        {
          id: String(user._id),
          name: user.name || null,
          email: user.email || null,
          role: user.role || null,
          status: user.status || null,
        },
        null,
        2
      )
    );
  }

  const accountValid =
    Boolean(user) &&
    user.role === "super_admin" &&
    user.status === "active";

  console.log(
    `Active Super Admin verification: ${accountValid ? "PASS" : "FAIL"}`
  );

  console.log("\n==========================================");

  if (!accountValid) {
    throw new Error(
      "The expected active Super Admin account was not verified."
    );
  }

  console.log("PHASE 5.1.5 AUDIT: PASS");
  console.log("NO DATABASE CHANGES");
  console.log("==========================================\n");
};

try {
  await runAudit();
} catch (error) {
  console.error("\nModel binding audit failed:");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
