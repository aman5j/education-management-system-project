import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

await import("dotenv/config");
const { default: mongoose } = await import("mongoose");
const candidates = {
  students: ["rollNo_1", "email_1", "unique_nonempty_student_email"],
  payments: ["receipt_no_1"], roles: ["name_1"], supportcounters: ["name_1"],
  supporttickets: ["ticketNumber_1"],
  websitebannersettings: ["key_1", "institute_key_unique"],
  websitecareersettings: ["key_1", "institute_key_unique"],
  websitecategoryhighlightsettings: ["key_1", "institute_key_unique"],
  websitecertificatesectionsettings: ["key_1", "institute_key_unique"],
  websitecontactsettings: ["key_1"], websitecoursecategorysettings: ["key_1"],
  websitefootersettings: ["key_1", "institute_key_unique"], websitefreevideosettings: ["key_1", "institute_key_unique"],
  websiteheadersettings: ["key_1", "institute_key_unique"], websitemenusettings: ["key_1", "institute_key_unique"],
  websitepartnersettings: ["key_1", "institute_key_unique"], websiteplacementsettings: ["key_1", "institute_key_unique"],
  websitestudyresourcesettings: ["key_1", "institute_key_unique"], websiteteamsettings: ["key_1", "institute_key_unique"],
  websitetestimonialsettings: ["key_1", "institute_key_unique"], websitetrendingcoursesettings: ["key_1"],
};
const nested = {
  websitebannersettings: ["slides"], websitecareersettings: ["jobs"], websitecategoryhighlightsettings: ["items"],
  websitecertificatesectionsettings: ["listItems"], websitefootersettings: ["columnOneLinks"], websitefreevideosettings: ["videos"],
  websiteheadersettings: ["quickLinks"], websitemenusettings: ["items"], websitepartnersettings: ["logos"],
  websiteplacementsettings: ["stories"], websitestudyresourcesettings: ["items"], websiteteamsettings: ["members"],
  websitetestimonialsettings: ["testimonials"],
};
const scalar = { students: ["rollNo", "email"], payments: ["receipt_no"], roles: ["name"], supportcounters: ["name"], supporttickets: ["ticketNumber"] };
const sourceHints = {
  students: "Student model/controller; scoped roll/email constraints; no standalone email index declaration; rollNo sparse only.",
  payments: "Payment model/controller; scoped instituteId + receipt_no constraint; receipt field has no standalone index declaration.",
  roles: "Role model/controller; scoped partial unique index preserves global roles; verify role references.",
  supportcounters: "SupportCounter model; counter upsert uses { instituteId, name }.",
  supporttickets: "SupportTicket.ticketNumber has index:true; query searches institute scoped regex and sorts lastMessageAt/createdAt.",
  website: "Website settings model has root instituteId + key index; controller selects root document by authenticated instituteId and key.",
};
function sanitize(error) { return String(error?.message || error).replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[REDACTED_URI]"); }
function indexOptions(index) { return { ...index }; }
function summarizePlan(plan) {
  const stages = [];
  const walk = (node) => { if (!node || typeof node !== "object") return; if (node.stage) stages.push(node.stage); for (const value of Object.values(node)) if (value && typeof value === "object") Array.isArray(value) ? value.forEach(walk) : walk(value); };
  walk(plan); return [...new Set(stages)];
}
async function main() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI not configured.");
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 12000 });
  const db = mongoose.connection.db;
  console.log(`DATABASE=${db.databaseName} MODE=READ_ONLY`);
  const collections = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((x) => x.name));
  for (const [name, wanted] of Object.entries(candidates)) {
    if (!collections.has(name)) { console.log(JSON.stringify({ collection: name, status: "BLOCKED_COLLECTION_MISSING" })); continue; }
    const coll = db.collection(name);
    const [indexes, stats] = await Promise.all([
      coll.listIndexes().toArray(), coll.aggregate([{ $indexStats: {} }]).toArray().catch((error) => [{ _statsError: sanitize(error) }]),
    ]);
    if (stats[0]?._statsError) console.log(JSON.stringify({ type: "INDEX_STATS", collection: name, status: "BLOCKED", error: stats[0]._statsError }));
    const usage = new Map(stats.filter((x) => x.name).map((x) => [x.name, { accesses: x.accesses?.ops ?? null, since: x.accesses?.since ?? null }]));
    for (const indexName of wanted) {
      const index = indexes.find((x) => x.name === indexName);
      console.log(JSON.stringify({ type: "INDEX", collection: name, index: index ? indexOptions(index) : { name: indexName, missing: true }, usage: index ? usage.get(indexName) || null : null, mongooseRecreation: name === "supporttickets" && indexName === "ticketNumber_1" ? "YES: field-level index:true may recreate nonunique {ticketNumber:1}" : "No matching standalone declaration identified; confirm model initialization" }));
    }
    for (const field of scalar[name] || []) {
      const duplicate = await coll.aggregate([
        { $match: { instituteId: { $type: "objectId" }, [field]: { $exists: true, $ne: null } } },
        { $group: { _id: { instituteId: "$instituteId", value: `$${field}` }, n: { $sum: 1 } } },
        { $match: { n: { $gt: 1 } } }, { $count: "groups" },
      ]).toArray();
      const ownershipGaps = name === "roles" ? null : await coll.countDocuments({ $or: [{ instituteId: { $exists: false } }, { instituteId: null }] });
      console.log(JSON.stringify({ type: "DATA", collection: name, field, scopedDuplicateGroups: duplicate[0]?.groups || 0, rootOwnershipGaps: field === (scalar[name]?.[0]) ? ownershipGaps : undefined }));
    }
    for (const arrayField of nested[name] || []) {
      const [rootDocs, elements] = await Promise.all([
        coll.countDocuments(),
        coll.aggregate([{ $unwind: { path: `$${arrayField}`, preserveNullAndEmptyArrays: false } }, { $group: { _id: null, total: { $sum: 1 }, missingInstituteId: { $sum: { $cond: [{ $eq: [{ $type: `$${arrayField}.instituteId` }, "missing"] }, 1, 0] } }, nullInstituteId: { $sum: { $cond: [{ $eq: [{ $type: `$${arrayField}.instituteId` }, "null"] }, 1, 0] } }, missingKey: { $sum: { $cond: [{ $eq: [{ $type: `$${arrayField}.key` }, "missing"] }, 1, 0] } } } }]).toArray(),
      ]);
      const duplicateKeysAcrossRoots = await coll.aggregate([
        { $unwind: `$${arrayField}` },
        { $group: { _id: { instituteId: { $ifNull: [`$${arrayField}.instituteId`, "<MISSING_OR_NULL>"] }, key: `$${arrayField}.key`, root: "$_id" } } },
        { $group: { _id: { instituteId: "$_id.instituteId", key: "$_id.key" }, roots: { $sum: 1 } } },
        { $match: { roots: { $gt: 1 } } }, { $count: "groups" },
      ]).toArray();
      console.log(JSON.stringify({ type: "NESTED_DATA", collection: name, array: arrayField, rootDocuments: rootDocs, elements: elements[0]?.total || 0, missingNestedInstituteId: elements[0]?.missingInstituteId || 0, nullNestedInstituteId: elements[0]?.nullInstituteId || 0, missingNestedKey: elements[0]?.missingKey || 0, duplicateNestedKeyGroupsAcrossRoots: duplicateKeysAcrossRoots[0]?.groups || 0, sourceDependency: "No nested instituteId schema/query dependency is known; inspect source before decisions." }));
    }
  }
  const examples = {
    students: { filter: { instituteId: "instituteId", rollNo: "rollNo" }, projection: { instituteId: 1, rollNo: 1 } },
    studentEmail: { collection: "students", filter: { instituteId: "instituteId", email: "email" }, projection: { instituteId: 1, email: 1 } },
    payments: { filter: { instituteId: "instituteId", receipt_no: "receipt_no" }, projection: { instituteId: 1, receipt_no: 1 } },
    roles: { filter: { instituteId: "instituteId", name: "name" }, projection: { instituteId: 1, name: 1 } },
    supportcounters: { filter: { instituteId: "instituteId", name: "name" }, projection: { instituteId: 1, name: 1 } },
    supporttickets: { filter: { instituteId: "instituteId", $or: [{ ticketNumber: { $regex: "phase4f-no-match", $options: "i" } }, { title: { $regex: "phase4f-no-match", $options: "i" } }, { student_id: { $in: [] } }] }, sort: { lastMessageAt: -1, createdAt: -1 }, projection: { instituteId: 1, ticketNumber: 1, lastMessageAt: 1, createdAt: 1 } },
  };
  for (const [label, spec] of Object.entries(examples)) {
    const name = spec.collection || label;
    if (!collections.has(name)) continue;
    const sample = await db.collection(name).findOne({ instituteId: { $type: "objectId" } }, { projection: spec.projection });
    if (!sample) { console.log(JSON.stringify({ type: "EXPLAIN", collection: name, status: "BLOCKED_NO_SCOPED_SAMPLE" })); continue; }
    const filter = Object.fromEntries(Object.entries(spec.filter).map(([field, value]) => [field, value === "instituteId" || value === "rollNo" || value === "email" || value === "receipt_no" || value === "name" ? sample[value] : value]));
    try {
      const result = await db.collection(name).find(filter, { projection: spec.projection, sort: spec.sort }).limit(20).explain("executionStats");
      console.log(JSON.stringify({ type: "EXPLAIN", collection: name, queryShape: Object.keys(filter), winningStages: summarizePlan(result.queryPlanner?.winningPlan), nReturned: result.executionStats?.nReturned ?? null, totalKeysExamined: result.executionStats?.totalKeysExamined ?? null, totalDocsExamined: result.executionStats?.totalDocsExamined ?? null }));
    } catch (error) { console.log(JSON.stringify({ type: "EXPLAIN", collection: name, status: "FAILED", error: sanitize(error) })); }
  }
  for (const name of Object.keys(candidates).filter((collection) => collection.startsWith("website"))) {
    if (!collections.has(name)) continue;
    const sample = await db.collection(name).findOne({ instituteId: { $type: "objectId" } }, { projection: { instituteId: 1, key: 1 } });
    if (!sample) { console.log(JSON.stringify({ type: "EXPLAIN", collection: name, queryShape: ["instituteId", "key"], status: "BLOCKED_NO_SCOPED_SAMPLE" })); continue; }
    try {
      const result = await db.collection(name).find({ instituteId: sample.instituteId, key: sample.key }, { projection: { instituteId: 1, key: 1 } }).limit(2).explain("executionStats");
      console.log(JSON.stringify({ type: "EXPLAIN", collection: name, queryShape: ["instituteId", "key"], winningStages: summarizePlan(result.queryPlanner?.winningPlan), nReturned: result.executionStats?.nReturned ?? null, totalKeysExamined: result.executionStats?.totalKeysExamined ?? null, totalDocsExamined: result.executionStats?.totalDocsExamined ?? null }));
    } catch (error) { console.log(JSON.stringify({ type: "EXPLAIN", collection: name, queryShape: ["instituteId", "key"], status: "FAILED", error: sanitize(error) })); }
  }
  console.log("DECISION_GUIDANCE: classify candidates KEEP / MODIFY / PROPOSE REMOVAL / INVESTIGATE / BLOCKED only after reviewing this output with models, controllers, live data and explain stages. This script never mutates data or indexes.");
  console.log(`SOURCE_HINTS=${JSON.stringify(sourceHints)}`);
}
main().catch((error) => { console.error(`AUDIT_FAILED: ${sanitize(error)}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); });
