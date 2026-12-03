/**
 * PHASE 4F.5.1 — LEGACY INDEX MIGRATION PLANNER
 *
 * READ ONLY:
 * - Does not insert, update, or delete documents.
 * - Does not create or drop indexes.
 * - Reports legacy index definitions, data state, scoped duplicates,
 *   nested Website Editor array state, and index usage where available.
 *
 * Run:
 *   node scripts/phase4fLegacyIndexMigrationPlan.js
 */

import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);
await import("dotenv/config");
const { default: mongoose } = await import("mongoose");

const SCALAR_CANDIDATES = [
  { collection: "students", field: "rollNo", indexes: ["rollNo_1"] },
  {
    collection: "students",
    field: "email",
    indexes: ["email_1", "unique_nonempty_student_email"],
  },
  { collection: "payments", field: "receipt_no", indexes: ["receipt_no_1"] },
  { collection: "roles", field: "name", indexes: ["name_1"] },
  { collection: "supportcounters", field: "name", indexes: ["name_1"] },
  {
    collection: "supporttickets",
    field: "ticketNumber",
    indexes: ["ticketNumber_1"],
  },
  ...[
    "websitebannersettings",
    "websitecareersettings",
    "websitecategoryhighlightsettings",
    "websitecertificatesectionsettings",
    "websitecontactsettings",
    "websitecoursecategorysettings",
    "websitefootersettings",
    "websitefreevideosettings",
    "websiteheadersettings",
    "websitemenusettings",
    "websitepartnersettings",
    "websiteplacementsettings",
    "websitestudyresourcesettings",
    "websiteteamsettings",
    "websitetestimonialsettings",
    "websitetrendingcoursesettings",
  ].map((collection) => ({
    collection,
    field: "key",
    indexes: ["key_1"],
  })),
];

const NESTED_CANDIDATES = [
  ["websitebannersettings", "slides", "institute_key_unique"],
  ["websitecareersettings", "jobs", "institute_key_unique"],
  ["websitecategoryhighlightsettings", "items", "institute_key_unique"],
  ["websitecertificatesectionsettings", "listItems", "institute_key_unique"],
  ["websitefootersettings", "columnOneLinks", "institute_key_unique"],
  ["websitefreevideosettings", "videos", "institute_key_unique"],
  ["websiteheadersettings", "quickLinks", "institute_key_unique"],
  ["websitemenusettings", "items", "institute_key_unique"],
  ["websitepartnersettings", "logos", "institute_key_unique"],
  ["websiteplacementsettings", "stories", "institute_key_unique"],
  ["websitestudyresourcesettings", "items", "institute_key_unique"],
  ["websiteteamsettings", "members", "institute_key_unique"],
  ["websitetestimonialsettings", "testimonials", "institute_key_unique"],
].map(([collection, arrayField, indexName]) => ({
  collection,
  arrayField,
  indexName,
}));

function printSection(title) {
  console.log("\n" + "=".repeat(72));
  console.log(title);
  console.log("=".repeat(72));
}

function safeJson(value) {
  return JSON.stringify(value, (key, item) => {
    if (item?._bsontype === "ObjectId") return item.toString();
    return item;
  });
}

async function getIndexUsage(collection) {
  try {
    const rows = await collection.aggregate([
      { $indexStats: {} },
    ]).toArray();

    return rows.map((item) => ({
      name: item.name,
      accesses: item.accesses?.ops ?? null,
      since: item.accesses?.since ?? null,
    }));
  } catch (error) {
    return {
      unavailable: true,
      reason: error.message,
    };
  }
}

async function inspectScalarCandidate(db, candidate, existingCollections) {
  const { collection: collectionName, field, indexes: candidateNames } = candidate;

  if (!existingCollections.has(collectionName)) {
    console.log(safeJson({
      collection: collectionName,
      field,
      status: "COLLECTION_MISSING",
    }));
    return;
  }

  const collection = db.collection(collectionName);
  const actualIndexes = await collection.listIndexes().toArray();

  const candidateIndexes = actualIndexes
    .filter((index) => candidateNames.includes(index.name))
    .map((index) => ({
      name: index.name,
      key: index.key,
      unique: index.unique === true,
      sparse: index.sparse === true,
      partialFilterExpression: index.partialFilterExpression ?? null,
    }));

  const total = await collection.countDocuments();
  const missing = await collection.countDocuments({
    [field]: { $exists: false },
  });
  const nulls = await collection.countDocuments({
    [field]: null,
  });
  const emptyStrings = await collection.countDocuments({
    [field]: { $type: "string", $regex: /^\s*$/ },
  });
  const nonemptyStrings = await collection.countDocuments({
    [field]: { $type: "string", $regex: /\S/ },
  });

  const typeGroups = await collection.aggregate([
    {
      $group: {
        _id: { $type: `$${field}` },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]).toArray();

  const scopedDuplicateGroups = await collection.aggregate([
    {
      $match: {
        [field]: { $exists: true, $ne: null },
        instituteId: { $type: "objectId" },
      },
    },
    {
      $group: {
        _id: {
          instituteId: "$instituteId",
          value: `$${field}`,
        },
        count: { $sum: 1 },
      },
    },
    { $match: { count: { $gt: 1 } } },
    { $count: "groups" },
  ]).toArray();

  const crossInstituteDuplicateGroups = await collection.aggregate([
    {
      $match: {
        [field]: { $exists: true, $ne: null },
        instituteId: { $type: "objectId" },
      },
    },
    {
      $group: {
        _id: `$${field}`,
        institutes: { $addToSet: "$instituteId" },
      },
    },
    {
      $match: {
        $expr: { $gt: [{ $size: "$institutes" }, 1] },
      },
    },
    { $count: "groups" },
  ]).toArray();

  const instituteCount = await collection.distinct("instituteId", {
    instituteId: { $type: "objectId" },
  });

  console.log(safeJson({
    collection: collectionName,
    field,
    totalDocuments: total,
    fieldState: {
      missing,
      nulls,
      emptyStrings,
      nonemptyStrings,
      typeGroups,
    },
    institutesWithRecords: instituteCount.length,
    scopedDuplicateGroups: scopedDuplicateGroups[0]?.groups ?? 0,
    crossInstituteDuplicateGroups:
      crossInstituteDuplicateGroups[0]?.groups ?? 0,
    candidateIndexesFound: candidateIndexes,
    candidateIndexesNotFound: candidateNames.filter(
      (name) => !candidateIndexes.some((index) => index.name === name)
    ),
  }));
}

async function inspectNestedCandidate(db, candidate, existingCollections) {
  const { collection: collectionName, arrayField, indexName } = candidate;

  if (!existingCollections.has(collectionName)) {
    console.log(safeJson({
      collection: collectionName,
      arrayField,
      status: "COLLECTION_MISSING",
    }));
    return;
  }

  const collection = db.collection(collectionName);
  const indexes = await collection.listIndexes().toArray();
  const foundIndex = indexes.find((index) => index.name === indexName);

  const documents = await collection.aggregate([
    {
      $project: {
        array: {
          $cond: [
            { $isArray: `$${arrayField}` },
            `$${arrayField}`,
            [],
          ],
        },
      },
    },
    { $unwind: "$array" },
    {
      $group: {
        _id: {
          instituteIdType: { $type: "$array.instituteId" },
          keyType: { $type: "$array.key" },
        },
        elements: { $sum: 1 },
      },
    },
    { $sort: { "_id.instituteIdType": 1, "_id.keyType": 1 } },
  ]).toArray();

  const documentCount = await collection.countDocuments();
  const documentsWithArray = await collection.countDocuments({
    [arrayField]: { $type: "array" },
  });

  console.log(safeJson({
    collection: collectionName,
    arrayField,
    totalDocuments: documentCount,
    documentsWithArray,
    nestedFieldGroups: documents,
    nestedIndex: foundIndex
      ? {
          name: foundIndex.name,
          key: foundIndex.key,
          unique: foundIndex.unique === true,
          sparse: foundIndex.sparse === true,
          partialFilterExpression:
            foundIndex.partialFilterExpression ?? null,
        }
      : null,
    nestedIndexStatus: foundIndex ? "FOUND_FOR_REVIEW" : "NOT_PRESENT",
  }));
}

async function main() {
  if (process.argv.length > 2) {
    throw new Error("This read-only planner accepts no command-line options.");
  }

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing. Check backend/.env.");
  }

  console.log("PHASE 4F.5.1 — LEGACY INDEX MIGRATION PLANNER");
  console.log("MODE: STRICTLY READ ONLY");
  console.log("No document or index changes will be performed.");

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000,
  });

  const db = mongoose.connection.db;

  console.log(`Connected database: ${db.databaseName}`);

  const existingCollections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray())
      .map((item) => item.name)
  );

  printSection("1. SCALAR LEGACY INDEX AND DATA REVIEW");

  for (const candidate of SCALAR_CANDIDATES) {
    await inspectScalarCandidate(db, candidate, existingCollections);
  }

  printSection("2. NESTED WEBSITE EDITOR INDEX AND ARRAY REVIEW");

  for (const candidate of NESTED_CANDIDATES) {
    await inspectNestedCandidate(db, candidate, existingCollections);
  }

  printSection("3. INDEX USAGE STATISTICS");

  const collectionsToInspect = [
    ...new Set([
      ...SCALAR_CANDIDATES.map((item) => item.collection),
      ...NESTED_CANDIDATES.map((item) => item.collection),
    ]),
  ];

  for (const collectionName of collectionsToInspect) {
    if (!existingCollections.has(collectionName)) continue;

    const usage = await getIndexUsage(db.collection(collectionName));

    console.log(safeJson({
      collection: collectionName,
      indexUsage: usage,
    }));
  }

  printSection("4. COMPLETION");

  console.log("READ-ONLY PLANNER COMPLETED.");
  console.log("No documents were inserted, updated, or deleted.");
  console.log("No indexes were created or dropped.");
  console.log("Index usage statistics may be unavailable on some deployments.");
  console.log("Review this complete output before any cleanup plan.");
}

main()
  .catch((error) => {
    console.error("\nPLANNER FAILED:");
    console.error(error?.stack || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
