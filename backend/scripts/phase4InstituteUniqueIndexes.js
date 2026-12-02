/**
 * Prepare institute-scoped unique indexes for Phase 4.
 *
 * Read-only validation:
 *   node scripts/phase4InstituteUniqueIndexes.js --check
 *
 * Build replacement indexes and then drop the replaced global unique indexes:
 *   node scripts/phase4InstituteUniqueIndexes.js --apply
 *
 * The script refuses to proceed when institute ownership is missing or when
 * scoped values collide. It never assigns instituteId or deletes documents.
 */
import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";

// Use public DNS servers for MongoDB SRV resolution.
dns.setServers(["1.1.1.1", "8.8.8.8"]);


const apply = process.argv.includes("--apply");
if (!apply && !process.argv.includes("--check")) {
  throw new Error("Choose --check or --apply.");
}

const replacements = [
  { collection: "students", fields: ["rollNo", "email"], indexes: [
    { key: { instituteId: 1, rollNo: 1 }, name: "institute_rollNo_unique" },
    { key: { instituteId: 1, email: 1 }, name: "institute_email_unique" },
  ] },
  { collection: "payments", fields: ["receipt_no"], indexes: [
    { key: { instituteId: 1, receipt_no: 1 }, name: "institute_receipt_unique" },
  ] },
  { collection: "roles", fields: ["name"], indexes: [
    { key: { instituteId: 1, name: 1 }, name: "institute_role_name_unique", partialFilterExpression: { instituteId: { $type: "objectId" } } },
  ], roleOnly: true },
  { collection: "supportcounters", fields: ["name"], indexes: [
    { key: { instituteId: 1, name: 1 }, name: "institute_support_counter_unique" },
  ] },
  { collection: "supporttickets", fields: ["ticketNumber"], indexes: [
    { key: { instituteId: 1, ticketNumber: 1 }, name: "institute_ticket_number_unique" },
  ] },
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
    fields: ["key"],
    indexes: [{ key: { instituteId: 1, key: 1 }, name: "institute_key_unique" }],
  })),
];

const hasKeys = (actual, expected) => {
  const actualEntries = Object.entries(actual);
  const expectedEntries = Object.entries(expected);
  return actualEntries.length === expectedEntries.length &&
    expectedEntries.every(([field, direction], index) =>
      actualEntries[index]?.[0] === field && actualEntries[index]?.[1] === direction
    );
};

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required.");
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const existingCollections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map(
      (collection) => collection.name
    )
  );
  let blocked = false;

  for (const plan of replacements) {
    if (!existingCollections.has(plan.collection)) {
      console.log(`${plan.collection}: collection is missing`);
      blocked = true;
      continue;
    }

    const collection = db.collection(plan.collection);
    const missingOwnership = await collection.countDocuments({
      $or: [{ instituteId: { $exists: false } }, { instituteId: null }],
    });
    const duplicateGroups = await collection.aggregate([
      { $match: plan.roleOnly ? { instituteId: { $type: "objectId" } } : {} },
      { $group: { _id: { instituteId: "$instituteId", values: plan.fields.map((field) => `$${field}`) }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $count: "groups" },
    ]).toArray();
    const duplicateCount = duplicateGroups[0]?.groups || 0;

    console.log(`${plan.collection}: missing instituteId=${missingOwnership}, duplicate groups=${duplicateCount}`);
    if (missingOwnership || duplicateCount) blocked = true;
  }

  if (blocked) {
    throw new Error("Resolve ownership gaps and scoped duplicates before applying indexes.");
  }

  if (!apply) {
    console.log("Index preflight passed. No database changes made.");
    return;
  }

  // Build and verify every replacement before dropping any global index.
  for (const plan of replacements) {
    const collection = db.collection(plan.collection);
    for (const index of plan.indexes) {
      await collection.createIndex(index.key, {
        unique: true,
        name: index.name,
        ...(index.partialFilterExpression ? { partialFilterExpression: index.partialFilterExpression } : {}),
      });
    }
    const indexes = await collection.listIndexes().toArray();
    for (const expected of plan.indexes) {
      const replacement = indexes.find((item) => item.name === expected.name && item.unique === true);
      if (!replacement || !hasKeys(replacement.key, expected.key)) {
        throw new Error(`Replacement index verification failed for ${plan.collection}.${expected.name}`);
      }
      if (
        expected.partialFilterExpression &&
        replacement.partialFilterExpression?.instituteId?.$type !==
          expected.partialFilterExpression.instituteId.$type
      ) {
        throw new Error(`Replacement index filter verification failed for ${plan.collection}.${expected.name}`);
      }
    }
  }

  // Drop only the old unique single-field indexes after replacement indexes exist.
  for (const plan of replacements) {
    const collection = db.collection(plan.collection);
    const indexes = await collection.listIndexes().toArray();
    for (const field of plan.fields) {
      for (const index of indexes) {
        if (index.unique === true && hasKeys(index.key, { [field]: 1 })) {
          await collection.dropIndex(index.name);
          console.log(`Dropped replaced index ${plan.collection}.${index.name}`);
        }
      }
    }
  }

  console.log("Institute-scoped unique indexes applied.");
};

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => mongoose.disconnect());
