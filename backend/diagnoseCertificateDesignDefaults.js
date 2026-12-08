
import "dotenv/config";
import mongoose from "mongoose";
import dns from "dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const COLLECTION = "certificatedesigns";

const run = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI missing in backend/.env");
    }

    console.log("Connecting to MongoDB using IPv4...");

    await mongoose.connect(process.env.MONGO_URI, {
      family: 4,
      serverSelectionTimeoutMS: 30000,
      connectTimeoutMS: 30000,
      socketTimeoutMS: 60000,
      maxPoolSize: 1,
      minPoolSize: 0,
    });

    console.log("CONNECTED:", mongoose.connection.name);
    console.log("COLLECTION:", COLLECTION);

    const collection =
      mongoose.connection.collection(COLLECTION);

    const [indexes, total, legacyDefaults, typeDefaults, institutes] =
      await Promise.all([
        collection.indexes(),

        collection.countDocuments({}),

        collection.find(
          { isDefault: true },
          {
            projection: {
              _id: 1,
              instituteId: 1,
              name: 1,
              status: 1,
              isDefault: 1,
              defaultForCertificateTypes: 1,
              version: 1,
            },
          }
        ).toArray(),

        collection.find(
          {
            defaultForCertificateTypes: {
              $exists: true,
              $ne: [],
            },
          },
          {
            projection: {
              _id: 1,
              instituteId: 1,
              name: 1,
              status: 1,
              isDefault: 1,
              defaultForCertificateTypes: 1,
            },
          }
        ).toArray(),

        collection.distinct("instituteId"),
      ]);

    console.log("\n========== COLLECTION SUMMARY ==========");
    console.log({
      database: mongoose.connection.name,
      collection: COLLECTION,
      totalDesigns: total,
      institutesWithDesigns: institutes.length,
      legacyDefaultCount: legacyDefaults.length,
      typeSpecificDefaultCount: typeDefaults.length,
    });

    console.log("\n========== EXISTING INDEXES ==========");

    for (const index of indexes) {
      console.log({
        name: index.name,
        key: index.key,
        unique: Boolean(index.unique),
        partialFilterExpression:
          index.partialFilterExpression || null,
      });
    }

    console.log("\n========== LEGACY DEFAULT DESIGNS ==========");

    console.dir(legacyDefaults, { depth: 5 });

    console.log("\n========== EXISTING TYPE DEFAULTS ==========");

    console.dir(typeDefaults, { depth: 5 });

    console.log("\n========== DUPLICATE LEGACY DEFAULT CHECK ==========");

    const duplicateLegacy = await collection.aggregate([
      { $match: { isDefault: true } },
      {
        $group: {
          _id: "$instituteId",
          count: { $sum: 1 },
          designs: {
            $push: {
              id: "$_id",
              name: "$name",
              status: "$status",
            },
          },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ]).toArray();

    console.dir(duplicateLegacy, { depth: 5 });

    console.log("\n========== DUPLICATE TYPE DEFAULT CHECK ==========");

    const duplicateTypes = await collection.aggregate([
      {
        $unwind: "$defaultForCertificateTypes",
      },
      {
        $group: {
          _id: {
            instituteId: "$instituteId",
            certificateType: "$defaultForCertificateTypes",
          },
          count: { $sum: 1 },
          designs: {
            $push: {
              id: "$_id",
              name: "$name",
              status: "$status",
            },
          },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ]).toArray();

    console.dir(duplicateTypes, { depth: 5 });

    console.log("\n========== FINAL RESULT ==========");

    if (duplicateLegacy.length || duplicateTypes.length) {
      console.log("REVIEW_REQUIRED: duplicate defaults exist.");
    } else {
      console.log("PASS: no duplicate defaults detected.");
    }

    console.log(
      "READ_ONLY: no database documents or indexes were changed."
    );
  } catch (error) {
    console.error("DIAGNOSTIC_FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MongoDB disconnected.");
    }
  }
};

run();
