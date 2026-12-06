import mongoose from "mongoose";

const uri = process.env.EMS_STUDENT_PORTAL_AUDIT_URI;
const expectedCollections = [
  "users",
  "institutesettings",
  "students",
  "studentadmissions",
  "attendance",
  "payments",
  "courses",
  "batches",
  "subjects",
  "exams",
  "halltickets",
  "examresults",
  "examaccessrequests",
  "supporttickets",
  "supportmessages",
  "supportcounters",
  "notifications",
  "alertnotices",
  "alertnoticedismissals",
  "leaverequests",
  "certificates",
  "notes",
  "assignments",
  "assignmentsubmissions",
  "assignmentsubmissionversions",
  "assignmentevaluations",
];

const assertSafeAuditTarget = (connectionString) => {
  if (!connectionString) {
    throw new Error("Set EMS_STUDENT_PORTAL_AUDIT_URI to an explicitly selected non-production MongoDB URI.");
  }

  const parsed = new URL(connectionString);
  const host = parsed.hostname.toLowerCase();
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  const isLocal = ["localhost", "127.0.0.1", "::1"].includes(host);
  const markedNonProduction = /(^|[_-])(dev|development|staging|stage|test|testing)([_-]|$)/i.test(database);

  if (!database || ["admin", "local", "config"].includes(database.toLowerCase())) {
    throw new Error("Audit URI must name an application database.");
  }
  if (!isLocal && !markedNonProduction) {
    throw new Error("Refusing an unmarked remote database; select a known non-production database explicitly.");
  }

  return { host, database };
};

const run = async () => {
  let target;

  try {
    target = assertSafeAuditTarget(uri);
    await mongoose.connect(uri, {
      readPreference: "secondaryPreferred",
      serverSelectionTimeoutMS: 8000,
    });

    const collections = new Set(
      (await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray())
        .map((item) => item.name)
    );
    const rows = [];

    for (const name of expectedCollections) {
      if (!collections.has(name)) {
        rows.push({
          collection: name,
          collectionPresent: false,
          total: 0,
          missingInstituteId: 0,
          verifiedOwnershipMappingRequired: 0,
        });
        continue;
      }

      const collection = mongoose.connection.db.collection(name);
      const [total, missingInstituteId] = await Promise.all([
        collection.countDocuments({}, { maxTimeMS: 10000 }),
        collection.countDocuments(
          {
            $or: [
              { instituteId: { $exists: false } },
              { instituteId: null },
            ],
          },
          { maxTimeMS: 10000 }
        ),
      ]);

      rows.push({
        collection: name,
        collectionPresent: true,
        total,
        missingInstituteId,
        verifiedOwnershipMappingRequired: missingInstituteId,
      });
    }

    console.log(JSON.stringify({
      auditMode: "read-only",
      target: { host: target.host, database: target.database },
      collections: rows,
      recordsChanged: 0,
    }, null, 2));
  } catch (error) {
    console.error(`READ-ONLY AUDIT BLOCKED/FAILED: ${error.message}`);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState) {
      await mongoose.disconnect();
    }
  }
};

await run();
