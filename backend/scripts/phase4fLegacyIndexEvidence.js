
import dns from "node:dns";

// DNS override is intentionally limited to this standalone audit script.
dns.setServers(["1.1.1.1", "8.8.8.8"]);
await import("dotenv/config");
const { default: mongoose } = await import("mongoose");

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
  "websitetrendingcoursesettings",
];

const NESTED_INDEX_PATHS = [
  ["websitebannersettings", "slides", "slides.instituteId", "slides.key"],
  ["websitecareersettings", "jobs", "jobs.instituteId", "jobs.key"],
  ["websitecategoryhighlightsettings", "items", "items.instituteId", "items.key"],
  ["websitecertificatesectionsettings", "listItems", "listItems.instituteId", "listItems.key"],
  ["websitefootersettings", "columnOneLinks", "columnOneLinks.instituteId", "columnOneLinks.key"],
  ["websitefreevideosettings", "videos", "videos.instituteId", "videos.key"],
  ["websiteheadersettings", "quickLinks", "quickLinks.instituteId", "quickLinks.key"],
  ["websitemenusettings", "items", "items.instituteId", "items.key"],
  ["websitepartnersettings", "logos", "logos.instituteId", "logos.key"],
  ["websiteplacementsettings", "stories", "stories.instituteId", "stories.key"],
  ["websitestudyresourcesettings", "items", "items.instituteId", "items.key"],
  ["websiteteamsettings", "members", "members.instituteId", "members.key"],
  ["websitetestimonialsettings", "testimonials", "testimonials.instituteId", "testimonials.key"],
];

const EXPECTED_SCOPED_INDEXES = {
  students: [
    { name: "institute_rollNo_unique", keys: { instituteId: 1, rollNo: 1 } },
    { name: "institute_email_unique", keys: { instituteId: 1, email: 1 } },
  ],
  payments: [
    { name: "institute_receipt_unique", keys: { instituteId: 1, receipt_no: 1 } },
  ],
  roles: [
    {
      name: "institute_role_name_unique",
      keys: { instituteId: 1, name: 1 },
      partialFilterExpression: { instituteId: { $type: "objectId" } },
    },
  ],
  supportcounters: [
    { name: "institute_support_counter_unique", keys: { instituteId: 1, name: 1 } },
  ],
  supporttickets: [
    { name: "institute_ticket_number_unique", keys: { instituteId: 1, ticketNumber: 1 } },
  ],
};

for (const collectionName of TARGET_COLLECTIONS.filter((name) => name.startsWith("website"))) {
  EXPECTED_SCOPED_INDEXES[collectionName] = [
    { name: "institute_key_unique", keys: { instituteId: 1, key: 1 } },
  ];
}

const LEGACY_INDEXES_TO_REVIEW = {
  students: ["rollNo_1", "email_1", "unique_nonempty_student_email"],
  payments: ["receipt_no_1"],
  roles: ["name_1"],
  supportcounters: ["name_1"],
  supporttickets: ["ticketNumber_1"],
};

for (const collectionName of TARGET_COLLECTIONS.filter((name) => name.startsWith("website"))) {
  LEGACY_INDEXES_TO_REVIEW[collectionName] = ["key_1"];
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, stable(value[key])])
    );
  }
  return value;
}

function sameObject(a, b) {
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

function sameIndexKeys(actual, expected) {
  return sameObject(actual, expected);
}

function indexMatches(index, expected) {
  if (!sameIndexKeys(index.key, expected.keys)) return false;
  if (index.unique !== true) return false;

  if (expected.partialFilterExpression) {
    return sameObject(index.partialFilterExpression, expected.partialFilterExpression);
  }

  return !index.partialFilterExpression;
}

function getBsonType(value) {
  if (value === undefined) return "missing";
  if (value === null) return "null";
  if (value?._bsontype === "ObjectId") return "objectId";
  if (Array.isArray(value)) return "array";
  if (value instanceof Date) return "date";
  return typeof value;
}

function classifyEmail(value) {
  if (value === undefined) return "MISSING";
  if (value === null) return "NULL";
  if (typeof value !== "string") return `OTHER_${getBsonType(value).toUpperCase()}`;
  if (value.trim() === "") return "EMPTY_STRING";
  return "NONEMPTY_STRING";
}

async function main() {
  const uri = process.env.MONGO_URI;

  if (!uri) {
    throw new Error("MONGO_URI is missing. Check backend/.env.");
  }

  console.log("====================================================");
  console.log("PHASE 4F.3 — LEGACY INDEX EVIDENCE AUDIT");
  console.log("MODE: READ ONLY — NO DOCUMENT OR INDEX CHANGES");
  console.log("====================================================");

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000,
  });

  const db = mongoose.connection.db;
  console.log(`Connected database: ${db.databaseName}`);
  console.log(`Target collections: ${TARGET_COLLECTIONS.length}`);

  const existingCollections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((item) => item.name)
  );

  console.log("\n1. TARGET COLLECTION INVENTORY");
  let missingCollections = 0;

  for (const name of TARGET_COLLECTIONS) {
    const exists = existingCollections.has(name);
    if (!exists) missingCollections += 1;
    console.log(`${exists ? "FOUND" : "MISSING"}: ${name}`);
  }

  console.log(
    `Collection summary: ${TARGET_COLLECTIONS.length - missingCollections}/${TARGET_COLLECTIONS.length} found; ${missingCollections} missing`
  );

  console.log("\n2. ROLE OWNERSHIP METADATA");
  if (existingCollections.has("roles")) {
    const roleGroups = await db.collection("roles").aggregate([
      {
        $project: {
          name: { $ifNull: ["$name", "<MISSING_NAME>"] },
          roleType: { $ifNull: ["$roleType", "<MISSING>"] },
          isSystem: { $ifNull: ["$isSystem", "<MISSING>"] },
          instituteIdType: { $type: "$instituteId" },
        },
      },
      {
        $group: {
          _id: {
            name: "$name",
            roleType: "$roleType",
            isSystem: "$isSystem",
            instituteIdType: "$instituteIdType",
          },
          count: { $sum: 1 },
        },
      },
      { $sort: { "_id.name": 1, "_id.roleType": 1 } },
    ]).toArray();

    if (roleGroups.length === 0) {
      console.log("No role documents found.");
    } else {
      for (const group of roleGroups) {
        console.log(
          JSON.stringify({
            name: group._id.name,
            roleType: group._id.roleType,
            isSystem: group._id.isSystem,
            instituteIdType: group._id.instituteIdType,
            count: group.count,
          })
        );
      }
    }
  } else {
    console.log("SKIPPED: roles collection is missing.");
  }

  console.log("\n3. STUDENT EMAIL STATE");
  if (existingCollections.has("students")) {
    const emailGroups = await db.collection("students").aggregate([
      {
        $project: {
          emailState: {
            $switch: {
              branches: [
                { case: { $eq: [{ $type: "$email" }, "missing"] }, then: "MISSING" },
                { case: { $eq: ["$email", null] }, then: "NULL" },
                {
                  case: {
                    $and: [
                      { $eq: [{ $type: "$email" }, "string"] },
                      { $eq: [{ $trim: { input: "$email" } }, ""] },
                    ],
                  },
                  then: "EMPTY_STRING",
                },
                { case: { $eq: [{ $type: "$email" }, "string"] }, then: "NONEMPTY_STRING" },
              ],
              default: "OTHER_TYPE",
            },
          },
        },
      },
      { $group: { _id: "$emailState", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]).toArray();

    for (const group of emailGroups) {
      console.log(`${group._id}: ${group.count}`);
    }
    console.log(`Total student email records: ${emailGroups.reduce((sum, item) => sum + item.count, 0)}`);
  } else {
    console.log("SKIPPED: students collection is missing.");
  }

  console.log("\n4. EXPECTED INSTITUTE-SCOPED INDEX VERIFICATION");
  for (const [collectionName, expectedIndexes] of Object.entries(EXPECTED_SCOPED_INDEXES)) {
    if (!existingCollections.has(collectionName)) {
      console.log(`SKIPPED — collection missing: ${collectionName}`);
      continue;
    }

    const indexes = await db.collection(collectionName).indexes();

    for (const expected of expectedIndexes) {
      const match = indexes.find((index) => indexMatches(index, expected));

      if (match) {
        const canonicalName = match.name === expected.name;
        console.log(
          `${canonicalName ? "PASS" : "PASS_DIFFERENT_NAME"}: ${collectionName}.${expected.name} -> actual index "${match.name}"`
        );
      } else {
        console.log(`MISSING_OR_MISMATCHED: ${collectionName}.${expected.name}`);
      }
    }
  }

  console.log("\n5. LEGACY GLOBAL INDEX INVENTORY");
  for (const [collectionName, legacyNames] of Object.entries(LEGACY_INDEXES_TO_REVIEW)) {
    if (!existingCollections.has(collectionName)) {
      console.log(`SKIPPED — collection missing: ${collectionName}`);
      continue;
    }

    const indexes = await db.collection(collectionName).indexes();

    for (const legacyName of legacyNames) {
      const found = indexes.find((index) => index.name === legacyName);

      if (found) {
        console.log(
          `REVIEW — ${collectionName}.${legacyName}: ${JSON.stringify({
            key: found.key,
            unique: found.unique === true,
            sparse: found.sparse === true,
            partialFilterExpression: found.partialFilterExpression ?? null,
          })}`
        );
      } else {
        console.log(`NOT_PRESENT: ${collectionName}.${legacyName}`);
      }
    }
  }

  console.log("\n6. WEBSITE EMBEDDED ARRAY FIELD EVIDENCE");
  for (const [collectionName, arrayField, institutePath, keyPath] of NESTED_INDEX_PATHS) {
    if (!existingCollections.has(collectionName)) {
      console.log(`SKIPPED — collection missing: ${collectionName}.${arrayField}`);
      continue;
    }

    const docs = await db.collection(collectionName)
      .find({}, { projection: { _id: 1, [arrayField]: 1 } })
      .toArray();

    let documentCount = docs.length;
    let elementCount = 0;
    let nestedInstituteIdMissing = 0;
    let nestedInstituteIdObjectId = 0;
    let nestedInstituteIdOther = 0;
    let nestedKeyMissing = 0;
    let nestedKeyString = 0;
    let nestedKeyOther = 0;

    for (const doc of docs) {
      const elements = Array.isArray(doc[arrayField]) ? doc[arrayField] : [];

      for (const element of elements) {
        elementCount += 1;

        const instituteType = getBsonType(element?.instituteId);
        if (instituteType === "missing") nestedInstituteIdMissing += 1;
        else if (instituteType === "objectId") nestedInstituteIdObjectId += 1;
        else nestedInstituteIdOther += 1;

        const keyType = getBsonType(element?.key);
        if (keyType === "missing") nestedKeyMissing += 1;
        else if (keyType === "string") nestedKeyString += 1;
        else nestedKeyOther += 1;
      }
    }

    const indexes = await db.collection(collectionName).indexes();
    const nestedIndex = indexes.filter((index) =>
      Object.keys(index.key ?? {}).some(
        (path) => path === institutePath || path === keyPath
      )
    );

    console.log(
      JSON.stringify({
        collection: collectionName,
        arrayField,
        documents: documentCount,
        elements: elementCount,
        nestedInstituteId: {
          missing: nestedInstituteIdMissing,
          objectId: nestedInstituteIdObjectId,
          other: nestedInstituteIdOther,
        },
        nestedKey: {
          missing: nestedKeyMissing,
          string: nestedKeyString,
          other: nestedKeyOther,
        },
        relatedIndexes: nestedIndex.map((index) => ({
          name: index.name,
          key: index.key,
          unique: index.unique === true,
          sparse: index.sparse === true,
          partialFilterExpression: index.partialFilterExpression ?? null,
        })),
      })
    );
  }

  console.log("\n7. COMPLETE INDEX INVENTORY FOR ALL TARGET COLLECTIONS");
  for (const collectionName of TARGET_COLLECTIONS) {
    if (!existingCollections.has(collectionName)) continue;

    const indexes = await db.collection(collectionName).indexes();
    console.log(`\n[${collectionName}]`);

    for (const index of indexes) {
      console.log(
        JSON.stringify({
          name: index.name,
          key: index.key,
          unique: index.unique === true,
          sparse: index.sparse === true,
          partialFilterExpression: index.partialFilterExpression ?? null,
        })
      );
    }
  }

  console.log("\n====================================================");
  console.log("AUDIT COMPLETED — READ ONLY");
  console.log("No documents were inserted, updated, or deleted.");
  console.log("No indexes were created or dropped.");
  console.log("Review all findings before any migration.");
  console.log("====================================================");
}

main()
  .catch((error) => {
    console.error("\nAUDIT FAILED:");
    console.error(error?.stack || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
