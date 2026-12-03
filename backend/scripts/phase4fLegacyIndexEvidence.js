/**
 * Phase 4F.2 — Legacy Index Evidence
 *
 * READ-ONLY SCRIPT.
 *
 * Collects:
 * - Role ownership statistics
 * - Student email state counts
 * - Website Editor embedded-array field-presence counts
 * - Actual index definitions for Phase 4F target collections
 *
 * Does NOT:
 * - Insert, update, or delete documents
 * - Create or drop indexes
 * - Run seed scripts
 * - Print document values or personal information
 *
 * Run:
 * node scripts/phase4fLegacyIndexEvidence.js
 */

import "dotenv/config";
import mongoose from "mongoose";
import dns from "dns";

import {
  findExpectedIndex,
} from "./phase4IndexHelpers.js";

// DNS override is scoped to this standalone audit script.
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const WEBSITE_ARRAYS = [
  { collection: "websitebannersettings", path: "slides" },
  { collection: "websitecareersettings", path: "jobs" },
  { collection: "websitecategoryhighlightsettings", path: "items" },
  { collection: "websitecertificatesectionsettings", path: "listItems" },
  { collection: "websitefootersettings", path: "columnOneLinks" },
  { collection: "websitefreevideosettings", path: "videos" },
  { collection: "websiteheadersettings", path: "quickLinks" },
  { collection: "websitemenusettings", path: "items" },
  { collection: "websitepartnersettings", path: "logos" },
  { collection: "websiteplacementsettings", path: "stories" },
  { collection: "websitestudyresourcesettings", path: "items" },
  { collection: "websiteteamsettings", path: "members" },
  { collection: "websitetestimonialsettings", path: "testimonials" },
];

const TARGET_COLLECTIONS = [
  "students",
  "payments",
  "roles",
  "supportcounters",
  "supporttickets",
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
  "websitet trendingcoursesettings".replace(" ", ""),
];

const EXPECTED_INDEXES = {
  students: [
    {
      name: "institute_rollNo_unique",
      key: { instituteId: 1, rollNo: 1 },
    },
    {
      name: "institute_email_unique",
      key: { instituteId: 1, email: 1 },
    },
  ],
  payments: [
    {
      name: "institute_receipt_unique",
      key: { instituteId: 1, receipt_no: 1 },
    },
  ],
  roles: [
    {
      name: "institute_role_name_unique",
      key: { instituteId: 1, name: 1 },
      partialFilterExpression: {
        instituteId: { $type: "objectId" },
      },
    },
  ],
  supportcounters: [
    {
      name: "institute_support_counter_unique",
      key: { instituteId: 1, name: 1 },
    },
  ],
  supporttickets: [
    {
      name: "institute_ticket_number_unique",
      key: { instituteId: 1, ticketNumber: 1 },
    },
  ],
};

for (const collection of TARGET_COLLECTIONS.filter((name) =>
  name.startsWith("website")
)) {
  EXPECTED_INDEXES[collection] = [
    {
      name: "institute_settings_key_unique",
      key: { instituteId: 1, key: 1 },
    },
  ];
}

const printSection = (title) => {
  console.log("\n" + "=".repeat(75));
  console.log(title);
  console.log("=".repeat(75));
};

const getBsonType = (expression) => ({
  $type: expression,
});

async function auditRoles(db, collectionNames) {
  printSection("1. ROLE OWNERSHIP COUNTS");

  if (!collectionNames.has("roles")) {
    console.log("SKIPPED: roles collection does not exist.");
    return;
  }

  const rows = await db.collection("roles").aggregate([
    {
      $group: {
        _id: {
          roleType: { $ifNull: ["$roleType", "(missing)"] },
          isSystem: { $ifNull: ["$isSystem", "(missing)"] },
          instituteIdType: getBsonType("$instituteId"),
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { "_id.roleType": 1, "_id.isSystem": 1 } },
  ]).toArray();

  console.log(JSON.stringify(rows, null, 2));
}

async function auditStudentEmails(db, collectionNames) {
  printSection("2. STUDENT EMAIL STATE COUNTS");

  if (!collectionNames.has("students")) {
    console.log("SKIPPED: students collection does not exist.");
    return;
  }

  const rows = await db.collection("students").aggregate([
    {
      $project: {
        emailType: getBsonType("$email"),
        emailValue: "$email",
      },
    },
    {
      $project: {
        state: {
          $switch: {
            branches: [
              {
                case: { $eq: ["$emailType", "missing"] },
                then: "MISSING",
              },
              {
                case: { $eq: ["$emailType", "null"] },
                then: "NULL",
              },
              {
                case: {
                  $and: [
                    { $eq: ["$emailType", "string"] },
                    { $eq: [{ $strLenCP: "$emailValue" }, 0] },
                  ],
                },
                then: "EMPTY_STRING",
              },
              {
                case: { $eq: ["$emailType", "string"] },
                then: "NONEMPTY_STRING",
              },
            ],
            default: "OTHER_TYPE",
          },
        },
      },
    },
    {
      $group: {
        _id: "$state",
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]).toArray();

  console.log(JSON.stringify(rows, null, 2));
}

async function auditWebsiteArrays(db, collectionNames) {
  printSection("3. WEBSITE EDITOR EMBEDDED ARRAY FIELD COUNTS");

  for (const item of WEBSITE_ARRAYS) {
    const { collection, path } = item;

    if (!collectionNames.has(collection)) {
      console.log(JSON.stringify({
        collection,
        arrayPath: path,
        status: "COLLECTION_MISSING",
      }));
      continue;
    }

    const source = db.collection(collection);

    const totalDocuments = await source.countDocuments();

    const documentsWithArray = await source.countDocuments({
      [path]: { $type: "array" },
    });

    const pipeline = [
      {
        $project: {
          elements: {
            $cond: [
              { $isArray: `$${path}` },
              `$${path}`,
              [],
            ],
          },
        },
      },
      { $unwind: "$elements" },
      {
        $project: {
          instituteIdType: getBsonType("$elements.instituteId"),
          keyType: getBsonType("$elements.key"),
        },
      },
      {
        $group: {
          _id: {
            instituteIdType: "$instituteIdType",
            keyType: "$keyType",
          },
          elementCount: { $sum: 1 },
        },
      },
      { $sort: { "_id.instituteIdType": 1, "_id.keyType": 1 } },
    ];

    const elementStates = await source.aggregate(pipeline).toArray();

    const totalElements = elementStates.reduce(
      (sum, row) => sum + row.elementCount,
      0
    );

    console.log(JSON.stringify({
      collection,
      arrayPath: path,
      totalDocuments,
      documentsWithArray,
      totalEmbeddedElements: totalElements,
      elementFieldStates: elementStates,
    }));
  }
}

async function auditIndexes(db, collectionNames) {
  printSection("4. LIVE INDEX DEFINITIONS AND SCOPED REPLACEMENTS");

  for (const collectionName of TARGET_COLLECTIONS) {
    if (!collectionNames.has(collectionName)) {
      console.log(JSON.stringify({
        collection: collectionName,
        status: "COLLECTION_MISSING",
      }));
      continue;
    }

    const collection = db.collection(collectionName);
    const indexes = await collection.listIndexes().toArray();

    const expected = EXPECTED_INDEXES[collectionName] || [];

    const expectedResults = expected.map((definition) => {
      const match = findExpectedIndex(indexes, definition);

      return {
        expectedName: definition.name,
        expectedKey: definition.key,
        expectedPartialFilter: definition.partialFilterExpression || null,
        status: match.status,
        actualMatchingName: match.index?.name || null,
      };
    });

    const safeIndexDefinitions = indexes.map((index) => ({
      name: index.name,
      key: index.key,
      unique: index.unique === true,
      sparse: index.sparse === true,
      partialFilterExpression: index.partialFilterExpression || null,
    }));

    console.log(JSON.stringify({
      collection: collectionName,
      expectedScopedIndexes: expectedResults,
      actualIndexes: safeIndexDefinitions,
    }));
  }
}

async function main() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing from backend/.env");
  }

  console.log("PHASE 4F.2 — READ-ONLY LEGACY INDEX EVIDENCE");
  console.log("No document or index mutations will be performed.");

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 20000,
    connectTimeoutMS: 20000,
  });

  const db = mongoose.connection.db;

  console.log(`Connected database: ${mongoose.connection.name}`);

  const collectionNames = new Set(
    (
      await db.listCollections({}, { nameOnly: true }).toArray()
    ).map((item) => item.name)
  );

  await auditRoles(db, collectionNames);
  await auditStudentEmails(db, collectionNames);
  await auditWebsiteArrays(db, collectionNames);
  await auditIndexes(db, collectionNames);

  printSection("AUDIT COMPLETE");
  console.log("RESULT: READ-ONLY EVIDENCE COLLECTION COMPLETED.");
  console.log("No documents or indexes were changed.");
}

main()
  .catch((error) => {
    console.error("\nAUDIT FAILED:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });