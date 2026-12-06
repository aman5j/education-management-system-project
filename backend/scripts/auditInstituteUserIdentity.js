import assert from "node:assert/strict";
import mongoose from "mongoose";

const uri = process.env.EMS_IDENTITY_AUDIT_URI;

if (!uri) {
  throw new Error("Set EMS_IDENTITY_AUDIT_URI to an explicitly supplied local audit snapshot URI.");
}

const parsed = new URL(uri);
const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
assert.ok(["127.0.0.1", "localhost", "::1"].includes(parsed.hostname.toLowerCase()), "Identity audit accepts local MongoDB only.");
assert.match(databaseName, /^ems_identity_audit_[a-z0-9_-]+$/i, "Identity audit requires an ems_identity_audit_* database.");

const connection = await mongoose.createConnection(uri, {
  serverSelectionTimeoutMS: 5000,
}).asPromise();

try {
  const usersCollection = connection.db.collection("users");
  const institutesCollection = connection.db.collection("institutes");
  const institutes = await institutesCollection.find({}, {
    projection: { _id: 1, name: 1, status: 1, provisioningStatus: 1 },
  }).toArray();
  const instituteIds = new Set(institutes.map((institute) => String(institute._id)));
  const users = await usersCollection.find({}, {
    projection: { _id: 1, email: 1, instituteId: 1 },
  }).toArray();

  const missingEmail = [];
  const missingInstituteId = [];
  const unmatchedInstitute = [];
  const emailGroups = new Map();

  for (const user of users) {
    const normalizedEmail = typeof user.email === "string"
      ? user.email.trim().toLowerCase()
      : "";
    if (!normalizedEmail) missingEmail.push(String(user._id));
    else {
      const group = emailGroups.get(normalizedEmail) || [];
      group.push(String(user._id));
      emailGroups.set(normalizedEmail, group);
    }

    if (!user.instituteId) missingInstituteId.push(String(user._id));
    else if (!instituteIds.has(String(user.instituteId))) {
      unmatchedInstitute.push({
        userId: String(user._id),
        instituteId: String(user.instituteId),
      });
    }
  }

  const duplicateNormalizedEmails = [...emailGroups.entries()]
    .filter(([, userIds]) => userIds.length > 1)
    .map(([email, userIds]) => ({ email, userIds }));
  const indexes = await usersCollection.listIndexes().toArray();
  const globalUniqueEmailIndex = indexes.some((index) =>
    index.unique === true &&
    index.key?.email === 1 &&
    Object.keys(index.key).length === 1
  );

  const report = {
    status: missingEmail.length || missingInstituteId.length || unmatchedInstitute.length || duplicateNormalizedEmails.length || !globalUniqueEmailIndex
      ? "CONFLICTS_FOUND"
      : "PASS",
    scope: "local supplied audit snapshot only",
    database: databaseName,
    readOnly: true,
    totals: { users: users.length, institutes: institutes.length },
    globalUniqueEmailIndex,
    missingEmailUserIds: missingEmail,
    missingInstituteIdUserIds: missingInstituteId,
    instituteReferencesWithoutMatch: unmatchedInstitute,
    duplicateNormalizedEmails,
    indexes: indexes.map(({ name, key, unique, partialFilterExpression, collation }) => ({
      name,
      key,
      unique: Boolean(unique),
      ...(partialFilterExpression ? { partialFilterExpression } : {}),
      ...(collation ? { collation } : {}),
    })),
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.status !== "PASS") process.exitCode = 2;
} finally {
  await connection.close();
}
