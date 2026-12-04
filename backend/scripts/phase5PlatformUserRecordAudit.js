
import dotenv from "dotenv";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);
dotenv.config();

const COLLECTIONS = ["superadmins", "platformusers"];

const runAudit = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const db = mongoose.connection.db;

  console.log("\n==========================================");
  console.log("PHASE 5.1.3 — PLATFORM USER RECORD AUDIT");
  console.log("MODE: READ ONLY");
  console.log("==========================================");
  console.log(`Database: ${db.databaseName}`);

  const existing = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray())
      .map((item) => item.name)
  );

  const results = {};

  for (const collectionName of COLLECTIONS) {
    console.log(`\n--- ${collectionName} ---`);

    if (!existing.has(collectionName)) {
      console.log("Collection not found.");
      results[collectionName] = [];
      continue;
    }

    const documents = await db
      .collection(collectionName)
      .find(
        {},
        {
          projection: {
            password: 0,
            passwordHash: 0,
            refreshToken: 0,
            refreshTokenHash: 0,
            accessToken: 0,
            resetToken: 0,
            resetPasswordToken: 0,
            otp: 0,
            secret: 0,
          },
        }
      )
      .limit(10)
      .toArray();

    results[collectionName] = documents;

    console.log(`Documents inspected: ${documents.length}`);

    for (const doc of documents) {
      console.log(
        JSON.stringify(
          {
            _id: doc._id,
            name: doc.name || doc.fullName || null,
            email: doc.email || null,
            role: doc.role || doc.userType || null,
            status: doc.status || null,
            createdAt: doc.createdAt || null,
            updatedAt: doc.updatedAt || null,
          },
          null,
          2
        )
      );
    }
  }

  const legacy = results.superadmins || [];
  const current = results.platformusers || [];

  console.log("\n==========================================");
  console.log("COMPARISON");
  console.log("==========================================");

  if (legacy.length === 0 || current.length === 0) {
    console.log("Both collections do not contain a record.");
  } else {
    const legacyEmails = legacy
      .map((doc) => String(doc.email || "").toLowerCase())
      .filter(Boolean);

    const currentEmails = current
      .map((doc) => String(doc.email || "").toLowerCase())
      .filter(Boolean);

    const matchingEmail = legacyEmails.some((email) =>
      currentEmails.includes(email)
    );

    console.log(`Matching email found: ${matchingEmail}`);
    console.log(
      `Same document ID found: ${legacy.some((a) =>
        current.some((b) => String(a._id) === String(b._id))
      )}`
    );
  }

  console.log("\nAUDIT COMPLETED — NO DATABASE CHANGES");
};

try {
  await runAudit();
} catch (error) {
  console.error("\nAudit failed:");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
