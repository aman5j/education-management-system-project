/**
 * Phase 4 institute-scoped index audit and controlled index creation.
 *
 *   node scripts/phase4InstituteUniqueIndexes.js --check  (read only)
 *   node scripts/phase4InstituteUniqueIndexes.js --apply  (creates indexes only)
 *
 * This script never changes documents or drops indexes. Legacy index removal
 * requires a separately reviewed plan after the read-only inventory.
 */
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);
await import("dotenv/config");
const { default: mongoose } = await import("mongoose");
const { findExpectedIndex, sameIndexKeys } = await import("./phase4IndexHelpers.js");


const mode = process.argv.slice(2);
if (mode.length !== 1 || !["--check", "--apply"].includes(mode[0])) {
  throw new Error("Choose exactly one mode: --check or --apply.");
}
const apply = mode[0] === "--apply";

const plans = [
  { collection: "students", fields: ["rollNo", "email"], indexes: [
    { key: { instituteId: 1, rollNo: 1 }, name: "institute_rollNo_unique" },
    { key: { instituteId: 1, email: 1 }, name: "institute_email_unique" },
  ] },
  { collection: "payments", fields: ["receipt_no"], indexes: [
    { key: { instituteId: 1, receipt_no: 1 }, name: "institute_receipt_unique" },
  ] },
  { collection: "roles", fields: ["name"], indexes: [
    { key: { instituteId: 1, name: 1 }, name: "institute_role_name_unique", partialFilterExpression: { instituteId: { $type: "objectId" } } },
  ] },
  { collection: "supportcounters", fields: ["name"], indexes: [
    { key: { instituteId: 1, name: 1 }, name: "institute_support_counter_unique" },
  ] },
  { collection: "supporttickets", fields: ["ticketNumber"], indexes: [
    { key: { instituteId: 1, ticketNumber: 1 }, name: "institute_ticket_number_unique" },
  ] },
  ...[
    "websitebannersettings", "websitecareersettings", "websitecategoryhighlightsettings",
    "websitecertificatesectionsettings", "websitecontactsettings", "websitecoursecategorysettings",
    "websitefootersettings", "websitefreevideosettings", "websiteheadersettings",
    "websitemenusettings", "websitepartnersettings", "websiteplacementsettings",
    "websitestudyresourcesettings", "websiteteamsettings", "websitetestimonialsettings",
    "websitetrendingcoursesettings",
  ].map((collection) => ({
    collection, fields: ["key"],
    indexes: [{ key: { instituteId: 1, key: 1 }, name: "institute_settings_key_unique" }],
  })),
];

const groupDuplicates = async (collection, field, scoped = true, roleOnly = false) => {
  const groupId = scoped ? { instituteId: "$instituteId", value: `$${field}` } : `$${field}`;
  return collection.aggregate([
    ...(roleOnly ? [{ $match: { instituteId: { $type: "objectId" } } }] : []),
    { $group: { _id: groupId, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: "groups" },
  ]).toArray();
};

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required.");
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  console.log(`Database: ${mongoose.connection.name} | Mode: ${apply ? "APPLY (create only)" : "READ ONLY CHECK"}`);

  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((item) => item.name));
  const rows = [];
  let blocked = false;

  for (const plan of plans) {
    if (!names.has(plan.collection)) {
      rows.push({ collection: plan.collection, status: "BLOCKED", reason: "collection missing; no collection will be created" });
      blocked = true;
      continue;
    }
    const collection = db.collection(plan.collection);
    const [total, missing, nulls, invalid, indexes] = await Promise.all([
      collection.countDocuments(),
      collection.countDocuments({ instituteId: { $exists: false } }),
      collection.countDocuments({ instituteId: { $exists: true, $eq: null } }),
      collection.countDocuments({ instituteId: { $exists: true, $ne: null, $not: { $type: "objectId" } } }),
      collection.listIndexes().toArray(),
    ]);
    const duplicateGroups = {};
    for (const field of plan.fields) {
      duplicateGroups[field] = (await groupDuplicates(collection, field, true, plan.collection === "roles"))[0]?.groups || 0;
    }
    const expectedStatus = plan.indexes.map((expected) => {
      const match = findExpectedIndex(indexes, expected);
      return { name: expected.name, key: expected.key, unique: true,
        partialFilterExpression: expected.partialFilterExpression || null,
        equivalentIndexName: match.status === "equivalent" ? match.index.name : undefined,
        status: match.status === "named" ? "PASS" : match.status === "equivalent" ? "PASS_DIFFERENT_NAME" : match.status === "name-conflict" ? "BLOCKED_NAME_CONFLICT" : "MISSING" };
    });
    const nameConflicts = expectedStatus.filter((item) => item.status === "BLOCKED_NAME_CONFLICT");
    // Role documents without instituteId are intentional platform/global roles;
    // the partial unique index deliberately excludes them.
    const ownershipGapsBlock = plan.collection !== "roles" && (missing || nulls);
    if (nameConflicts.length || ownershipGapsBlock || invalid || Object.values(duplicateGroups).some(Boolean)) blocked = true;
    const legacyCandidates = indexes.filter((index) => index.unique &&
      (plan.fields.some((field) => sameIndexKeys(index.key, { [field]: 1 })) ||
       (plan.collection.startsWith("website") && (Object.keys(index.key).includes("key") || Object.keys(index.key).some((key) => key.includes(".key"))))));
    const unexpectedNested = indexes.filter((index) => index.unique &&
      Object.keys(index.key).some((key) => key.includes(".") && (key.endsWith(".key") || key.endsWith(".instituteId"))));
    rows.push({ collection: plan.collection, status: "AUDITED", total, missing, nulls, invalid,
      duplicateGroups, globalRolesExcludedByPartialIndex: plan.collection === "roles" ? missing + nulls : undefined,
      expected: expectedStatus,
      legacyUniqueCandidates: legacyCandidates.map(({ name, key, unique, partialFilterExpression }) => ({ name, key, unique, partialFilterExpression })),
      unexpectedNestedUnique: unexpectedNested.map(({ name, key, unique, partialFilterExpression }) => ({ name, key, unique, partialFilterExpression })),
      actualIndexes: indexes.map(({ name, key, unique, partialFilterExpression, sparse }) => ({ name, key, unique: unique === true, partialFilterExpression: partialFilterExpression || null, sparse: sparse === true })) });
  }

  for (const row of rows) console.log(JSON.stringify(row));
  if (blocked) {
    console.log("RESULT: BLOCKED — resolve ownership, duplicate, collection, or index-name conflicts before applying.");
    process.exitCode = 1;
    return;
  }
  if (!apply) {
    const allPresent = rows.every((row) => row.expected?.every((item) => item.status.startsWith("PASS")));
    console.log(`RESULT: ${allPresent ? "PASS" : "WARNING"} — read-only inventory complete; legacy indexes are retained.`);
    return;
  }

  // Re-check all blockers above before any mutation. Create indexes one by one;
  // if an operation fails, stop and preserve all completed work for safe reruns.
  for (const plan of plans) {
    const collection = db.collection(plan.collection);
    for (const expected of plan.indexes) {
      let indexes = await collection.listIndexes().toArray();
      let match = findExpectedIndex(indexes, expected);
      if (match.status === "name-conflict") throw new Error(`${plan.collection}: index name ${expected.name} conflicts with a different definition.`);
      if (match.status === "equivalent") {
        console.log(`Found equivalent index ${plan.collection}.${match.index.name}; exact key, unique flag, and partial filter verified. Keeping its existing name.`);
        continue;
      }
      if (match.status === "missing") {
        console.log(`Creating ${plan.collection}.${expected.name} ${JSON.stringify(expected.key)}`);
        await collection.createIndex(expected.key, { unique: true, name: expected.name,
          ...(expected.partialFilterExpression ? { partialFilterExpression: expected.partialFilterExpression } : {}) });
      }
      indexes = await collection.listIndexes().toArray();
      match = findExpectedIndex(indexes, expected);
      if (match.status !== "named" && match.status !== "equivalent") throw new Error(`${plan.collection}: exact index verification failed for ${expected.name} (status ${match.status}).`);
      console.log(`Verified ${plan.collection}.${match.index.name}`);
    }
  }
  for (const plan of plans) {
    const indexes = await db.collection(plan.collection).listIndexes().toArray();
    for (const expected of plan.indexes) {
      const match = findExpectedIndex(indexes, expected);
      if (match.status !== "named" && match.status !== "equivalent") throw new Error(`${plan.collection}: final verification failed for ${expected.name} (status ${match.status}).`);
    }
  }
  console.log("RESULT: INDEXES CREATED AND VERIFIED. No legacy or nested indexes were dropped.");
};



main().catch((error) => { console.error(`FAILED: ${error.message}`); process.exitCode = 1; })
  .finally(async () => { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); });




