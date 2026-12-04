import "dotenv/config";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const EXPECTED_DATABASE = "education_management_system";

const PLATFORM_COLLECTIONS = new Set([
  "superadmins",
  "institutes",
]);

// This collection is kept separate until its actual purpose
// and application references have been confirmed.
const REVIEW_COLLECTIONS = new Set([
  "platformusers",
]);

const formatNumber = (value = 0) =>
  Number(value || 0).toLocaleString("en-IN");

const safeError = (error) =>
  String(error?.message || error).replace(
    /mongodb(?:\+srv)?:\/\/[^\s]+/gi,
    "[REDACTED CONNECTION STRING]"
  );

const line = () =>
  console.log(
    "------------------------------------------------------------"
  );

const main = async () => {
  console.log("============================================================");
  console.log("PHASE 5.5.3 — INSTITUTE-WISE DATA OVERVIEW");
  console.log("MODE: READ ONLY");
  console.log("============================================================");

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

    if (db.databaseName !== EXPECTED_DATABASE) {
      throw new Error(
        `Expected ${EXPECTED_DATABASE}, connected to ${db.databaseName}.`
      );
    }

    console.log(`Database: ${db.databaseName}`);
    console.log("Connection: Connected");
    console.log("");

    // --------------------------------------------------
    // 1. LOAD INSTITUTE REGISTRY
    // --------------------------------------------------

    const instituteCollectionExists = await db
      .listCollections(
        { name: "institutes" },
        { nameOnly: true }
      )
      .hasNext();

    if (!instituteCollectionExists) {
      throw new Error(
        "Platform institutes collection does not exist."
      );
    }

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
      .sort({ name: 1 })
      .toArray();

    if (institutes.length === 0) {
      throw new Error(
        "No registered institutes found. Overview cannot continue."
      );
    }

    const instituteMap = new Map(
      institutes.map((institute) => [
        String(institute._id),
        institute,
      ])
    );

    console.log("REGISTERED INSTITUTES");
    line();

    for (const institute of institutes) {
      console.log(
        `${institute.name} | ` +
        `id=${institute._id} | ` +
        `slug=${institute.slug || "N/A"} | ` +
        `status=${institute.status || "N/A"} | ` +
        `provisioning=${institute.provisioningStatus || "N/A"}`
      );
    }

    console.log("");
    console.log(
      `Total registered institutes: ${institutes.length}`
    );

    // --------------------------------------------------
    // 2. DISCOVER COLLECTIONS
    // --------------------------------------------------

    const collectionInfo = await db
      .listCollections({}, { nameOnly: true })
      .toArray();

    const collectionNames = collectionInfo
      .map((item) => item.name)
      .filter((name) => !name.startsWith("system."))
      .sort();

    const tenantCollections = collectionNames.filter(
      (name) =>
        !PLATFORM_COLLECTIONS.has(name) &&
        !REVIEW_COLLECTIONS.has(name)
    );

    const platformCollections = collectionNames.filter(
      (name) => PLATFORM_COLLECTIONS.has(name)
    );

    const reviewCollections = collectionNames.filter(
      (name) => REVIEW_COLLECTIONS.has(name)
    );

    console.log("");
    console.log("COLLECTION CLASSIFICATION");
    line();

    console.log(
      `Platform collections: ${platformCollections.length}`
    );

    console.log(
      `Institute-owned collection candidates: ${tenantCollections.length}`
    );

    console.log(
      `Unclassified / legacy review collections: ${reviewCollections.length}`
    );

    // --------------------------------------------------
    // 3. PLATFORM COLLECTION COUNTS
    // --------------------------------------------------

    console.log("");
    console.log("PLATFORM COLLECTIONS");
    line();

    for (const name of platformCollections) {
      const count = await db
        .collection(name)
        .countDocuments();

      console.log(
        `${name} | documents=${formatNumber(count)}`
      );
    }

    // --------------------------------------------------
    // 4. UNCLASSIFIED COLLECTION COUNTS
    // --------------------------------------------------

    console.log("");
    console.log("UNCLASSIFIED / LEGACY COLLECTIONS");
    line();

    for (const name of reviewCollections) {
      const count = await db
        .collection(name)
        .countDocuments();

      console.log(
        `${name} | documents=${formatNumber(count)} | status=REVIEW_CLASSIFICATION`
      );
    }

    // --------------------------------------------------
    // 5. INSTITUTE-WISE COUNTS
    // --------------------------------------------------

    const instituteTotals = new Map(
      institutes.map((institute) => [
        String(institute._id),
        {
          institute,
          totalDocuments: 0,
          collectionsWithRecords: 0,
          collectionsWithoutRecords: 0,
        },
      ])
    );

    const collectionResults = [];

    let totalTenantDocuments = 0;
    let totalMissingInstituteId = 0;
    let totalUnknownInstituteReferences = 0;

    console.log("");
    console.log("INSTITUTE-OWNED COLLECTION DETAILS");
    line();

    for (const collectionName of tenantCollections) {
      const collection = db.collection(collectionName);

      const [
        total,
        missingInstituteId,
        groups,
      ] = await Promise.all([
        collection.countDocuments(),

        collection.countDocuments({
          $or: [
            { instituteId: { $exists: false } },
            { instituteId: null },
          ],
        }),

        collection.aggregate([
          {
            $match: {
              instituteId: {
                $exists: true,
                $ne: null,
              },
            },
          },
          {
            $group: {
              _id: "$instituteId",
              count: { $sum: 1 },
            },
          },
        ]).toArray(),
      ]);

      const countsByInstitute = new Map(
        groups.map((group) => [
          String(group._id),
          group.count,
        ])
      );

      let assignedDocuments = 0;
      let unknownDocuments = 0;

      for (const group of groups) {
        const instituteId = String(group._id);

        if (!instituteMap.has(instituteId)) {
          unknownDocuments += group.count;
        } else {
          assignedDocuments += group.count;

          const summary = instituteTotals.get(instituteId);

          summary.totalDocuments += group.count;

          if (group.count > 0) {
            summary.collectionsWithRecords++;
          }
        }
      }

      const emptyInstituteCollections = institutes.length -
        groups.filter((group) =>
          instituteMap.has(String(group._id)) &&
          group.count > 0
        ).length;

      for (const institute of institutes) {
        const count =
          countsByInstitute.get(String(institute._id)) || 0;

        if (count === 0) {
          instituteTotals.get(String(institute._id))
            .collectionsWithoutRecords++;
        }
      }

      const result = {
        collection: collectionName,
        total,
        assignedDocuments,
        missingInstituteId,
        unknownDocuments,
        emptyInstituteCollections,
      };

      collectionResults.push(result);

      totalTenantDocuments += total;
      totalMissingInstituteId += missingInstituteId;
      totalUnknownInstituteReferences += unknownDocuments;

      console.log(
        `${collectionName} | ` +
        `total=${formatNumber(total)} | ` +
        `assigned=${formatNumber(assignedDocuments)} | ` +
        `missingInstituteId=${formatNumber(missingInstituteId)} | ` +
        `unknownInstituteRefs=${formatNumber(unknownDocuments)}`
      );

      for (const institute of institutes) {
        const count =
          countsByInstitute.get(String(institute._id)) || 0;

        console.log(
          `  - ${institute.name}: ${formatNumber(count)}`
        );
      }
    }

    // --------------------------------------------------
    // 6. INSTITUTE SUMMARY
    // --------------------------------------------------

    console.log("");
    console.log("INSTITUTE-WISE SUMMARY");
    line();

    for (const institute of institutes) {
      const summary = instituteTotals.get(
        String(institute._id)
      );

      console.log("");
      console.log(`INSTITUTE: ${institute.name}`);
      console.log(`Institute ID: ${institute._id}`);

      console.log(
        `Total institute-owned documents: ${formatNumber(
          summary.totalDocuments
        )}`
      );

      console.log(
        `Collections containing records: ${summary.collectionsWithRecords}`
      );

      console.log(
        `Collections with zero records: ${summary.collectionsWithoutRecords}`
      );
    }

    // --------------------------------------------------
    // 7. COLLECTION OWNERSHIP SUMMARY
    // --------------------------------------------------

    console.log("");
    console.log("OWNERSHIP SUMMARY");
    line();

    console.log(
      `Institute-owned candidate documents: ${formatNumber(
        totalTenantDocuments
      )}`
    );

    console.log(
      `Documents missing instituteId: ${formatNumber(
        totalMissingInstituteId
      )}`
    );

    console.log(
      `Documents referencing unknown institutes: ${formatNumber(
        totalUnknownInstituteReferences
      )}`
    );

    console.log("");

    if (
      totalMissingInstituteId > 0 ||
      totalUnknownInstituteReferences > 0
    ) {
      console.log(
        "[REVIEW] Ownership gaps exist. Do not assign institute IDs automatically."
      );
    } else {
      console.log(
        "[PASS] No missing or unknown institute ownership references found."
      );
    }

    // --------------------------------------------------
    // 8. FINAL SUMMARY
    // --------------------------------------------------

    console.log("");
    console.log("============================================================");
    console.log("PHASE 5.5.3 AUDIT SUMMARY");
    console.log("============================================================");

    console.log(
      `Registered institutes: ${institutes.length}`
    );

    console.log(
      `Total collections: ${collectionNames.length}`
    );

    console.log(
      `Platform collections: ${platformCollections.length}`
    );

    console.log(
      `Institute-owned candidates: ${tenantCollections.length}`
    );

    console.log(
      `Unclassified collections: ${reviewCollections.length}`
    );

    console.log(
      `Institute-owned candidate documents: ${formatNumber(
        totalTenantDocuments
      )}`
    );

    console.log(
      `Missing instituteId: ${formatNumber(
        totalMissingInstituteId
      )}`
    );

    console.log(
      `Unknown institute references: ${formatNumber(
        totalUnknownInstituteReferences
      )}`
    );

    console.log("");
    console.log("MODE: READ ONLY");
    console.log("NO DOCUMENTS INSERTED");
    console.log("NO DOCUMENTS UPDATED");
    console.log("NO DOCUMENTS DELETED");
    console.log("NO INDEXES CREATED OR DELETED");
    console.log("NO COLLECTIONS CREATED OR DELETED");
    console.log("============================================================");
  } finally {
    if (connection.readyState !== 0) {
      await connection.close();
    }
  }
};

main().catch((error) => {
  console.error("");
  console.error("INSTITUTE-WISE OVERVIEW FAILED:");
  console.error(safeError(error));
  process.exitCode = 1;
});