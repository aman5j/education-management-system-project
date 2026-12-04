import "dotenv/config";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);


const DATABASE_NAME = "education_management_system";

const PLATFORM_COLLECTIONS = [
  "superadmins",
  "institutes",
];

const safeError = (error) =>
  String(error?.message || error).replace(
    /mongodb(?:\+srv)?:\/\/[^\s]+/gi,
    "[REDACTED CONNECTION STRING]"
  );

const printLine = () => {
  console.log("--------------------------------------------------");
};

const main = async () => {
  console.log("==================================================");
  console.log("PHASE 5.5.1B — SHARED DATABASE OWNERSHIP AUDIT");
  console.log("MODE: READ ONLY");
  console.log("==================================================");

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  const connection = mongoose.createConnection(
    process.env.MONGO_URI,
    {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
      readPreference: "primary",
    }
  );

  try {
    await connection.asPromise();

    const db = connection.db;

    if (db.databaseName !== DATABASE_NAME) {
      throw new Error(
        `Expected ${DATABASE_NAME}, connected to ${db.databaseName}.`
      );
    }

    console.log(`Database: ${db.databaseName}`);
    console.log("Connection: Connected");
    console.log("");

    const collectionInfo = await db
      .listCollections({}, { nameOnly: true })
      .toArray();

    const collectionNames = collectionInfo
      .map((item) => item.name)
      .filter((name) => !name.startsWith("system."))
      .sort();

    const existingPlatformCollections =
      PLATFORM_COLLECTIONS.filter((name) =>
        collectionNames.includes(name)
      );

    const missingPlatformCollections =
      PLATFORM_COLLECTIONS.filter(
        (name) => !collectionNames.includes(name)
      );

    const tenantCollections = collectionNames.filter(
      (name) => !PLATFORM_COLLECTIONS.includes(name)
    );

    console.log("DATABASE SUMMARY");
    printLine();

    console.log(
      `Total collections: ${collectionNames.length}`
    );

    console.log(
      `Platform collections found: ${existingPlatformCollections.length}`
    );

    console.log(
      `Other collections to audit: ${tenantCollections.length}`
    );

    console.log("");

    console.log("PLATFORM COLLECTIONS");
    printLine();

    for (const name of PLATFORM_COLLECTIONS) {
      if (!collectionNames.includes(name)) {
        console.log(`[MISSING] ${name}`);
        continue;
      }

      const count = await db
        .collection(name)
        .countDocuments();

      console.log(`[FOUND] ${name}: ${count} documents`);
    }

    console.log("");
    console.log("INSTITUTE REGISTRY CHECK");
    printLine();

    const institutesCollectionExists =
      collectionNames.includes("institutes");

    let instituteIds = [];

    if (institutesCollectionExists) {
      instituteIds = await db
        .collection("institutes")
        .distinct("_id");

      console.log(
        `Registered institutes: ${instituteIds.length}`
      );

      const institutes = await db
        .collection("institutes")
        .find(
          {},
          {
            projection: {
              name: 1,
              slug: 1,
              domain: 1,
              status: 1,
              provisioningStatus: 1,
            },
          }
        )
        .toArray();

      for (const institute of institutes) {
        console.log(
          `- ${institute.name || "Unnamed"} | ` +
          `slug=${institute.slug || "N/A"} | ` +
          `status=${institute.status || "N/A"} | ` +
          `provisioning=${institute.provisioningStatus || "N/A"}`
        );
      }
    } else {
      console.log("[BLOCKED] institutes collection not found.");
    }

    console.log("");
    console.log("INSTITUTE-OWNED COLLECTION AUDIT");
    printLine();

    let totalTenantDocuments = 0;
    let totalMissingInstituteId = 0;
    let totalUnknownInstituteReferences = 0;
    let collectionsWithMissingOwnership = 0;

    for (const name of tenantCollections) {
      const collection = db.collection(name);

      const [
        total,
        assigned,
        missing,
        distinctInstituteIds,
      ] = await Promise.all([
        collection.countDocuments(),

        collection.countDocuments({
          instituteId: {
            $exists: true,
            $ne: null,
          },
        }),

        collection.countDocuments({
          $or: [
            { instituteId: { $exists: false } },
            { instituteId: null },
          ],
        }),

        collection.distinct("instituteId", {
          instituteId: {
            $exists: true,
            $ne: null,
          },
        }),
      ]);

      const knownIds = new Set(
        instituteIds.map((id) => String(id))
      );

      const unknownIds = distinctInstituteIds.filter(
        (id) => !knownIds.has(String(id))
      );

      const unknownCount = unknownIds.length
        ? await collection.countDocuments({
            instituteId: {
              $in: unknownIds,
            },
          })
        : 0;

      totalTenantDocuments += total;
      totalMissingInstituteId += missing;
      totalUnknownInstituteReferences += unknownCount;

      if (missing > 0 || unknownCount > 0) {
        collectionsWithMissingOwnership++;
      }

      let status = "PASS";

      if (missing > 0 || unknownCount > 0) {
        status = "REVIEW";
      }

      if (total === 0) {
        status = "EMPTY";
      }

      console.log(
        `${name} | total=${total} | ` +
        `withInstituteId=${assigned} | ` +
        `missingInstituteId=${missing} | ` +
        `unknownInstituteRefs=${unknownCount} | ` +
        `status=${status}`
      );
    }

    console.log("");
    console.log("OWNERSHIP SUMMARY");
    printLine();

    console.log(
      `Tenant candidate documents: ${totalTenantDocuments}`
    );

    console.log(
      `Documents missing instituteId: ${totalMissingInstituteId}`
    );

    console.log(
      `Documents referencing unknown institutes: ${totalUnknownInstituteReferences}`
    );

    console.log(
      `Collections requiring ownership review: ${collectionsWithMissingOwnership}`
    );

    console.log("");
    console.log("PLATFORM COLLECTION CHECK");
    printLine();

    console.log(
      `Missing expected Platform collections: ${
        missingPlatformCollections.length
      }`
    );

    for (const name of missingPlatformCollections) {
      console.log(`- ${name}`);
    }

    console.log("");
    console.log("==================================================");
    console.log("PHASE 5.5.1B AUDIT COMPLETE");
    console.log("MODE: READ ONLY");
    console.log("NO DOCUMENTS INSERTED");
    console.log("NO DOCUMENTS UPDATED");
    console.log("NO DOCUMENTS DELETED");
    console.log("NO INDEXES CREATED OR DELETED");
    console.log("==================================================");
  } finally {
    if (connection.readyState !== 0) {
      await connection.close();
    }
  }
};

main().catch((error) => {
  console.error("");
  console.error("SHARED DATABASE AUDIT FAILED:");
  console.error(safeError(error));
  process.exitCode = 1;
});