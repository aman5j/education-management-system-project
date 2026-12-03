import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

await import("dotenv/config");
const { default: mongoose } = await import("mongoose");
const safe = (e) => String(e?.message || e).replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[REDACTED_URI]");
if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not configured.");
try {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 12000 });
  const db = mongoose.connection.db;
  console.log(`DATABASE=${db.databaseName} MODE=READ_ONLY`);
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((x) => x.name));
  if (!names.has("users") || !names.has("roles")) { console.log("BLOCKED: users or roles collection is missing."); process.exitCode = 1; }
  else {
    const users = db.collection("users"); const roles = db.collection("roles");
    const [userCount, roleCount, globalRoles, tenantRoles, roleRefGroups, missingRefs, usersMissingInstitute, usersInvalidInstitute] = await Promise.all([
      users.countDocuments(), roles.countDocuments(),
      roles.countDocuments({ $or: [{ instituteId: { $exists: false } }, { instituteId: null }] }),
      roles.countDocuments({ instituteId: { $type: "objectId" } }),
      users.aggregate([{ $match: { assignedRole: { $type: "objectId" } } }, { $group: { _id: "$assignedRole", users: { $sum: 1 } } }]).toArray(),
      users.countDocuments({ assignedRole: { $exists: true, $ne: null, $not: { $type: "objectId" } } }),
      users.countDocuments({ $or: [{ instituteId: { $exists: false } }, { instituteId: null }] }),
      users.countDocuments({ instituteId: { $exists: true, $ne: null, $not: { $type: "objectId" } } }),
    ]);
    const roleIds = roleRefGroups.map((x) => x._id);
    const found = roleIds.length ? await roles.find({ _id: { $in: roleIds } }, { projection: { _id: 1, name: 1, instituteId: 1, roleType: 1, isSystem: 1 } }).toArray() : [];
    const foundById = new Map(found.map((role) => [String(role._id), role]));
    const orphanGroups = roleRefGroups.filter((x) => !foundById.has(String(x._id)));
    let ownershipMismatchUsers = 0;
    for (const group of roleRefGroups) {
      const role = foundById.get(String(group._id));
      if (!role) continue;
      const tenantRole = role.instituteId?._bsontype === "ObjectId";
      const mismatch = tenantRole
        ? await users.countDocuments({ assignedRole: group._id, instituteId: { $ne: role.instituteId } })
        : role.isSystem === true ? 0 : await users.countDocuments({ assignedRole: group._id, instituteId: { $type: "objectId" } });
      ownershipMismatchUsers += mismatch;
      console.log(JSON.stringify({ assignedRoleId: String(group._id), userReferences: group.users, roleExists: true, roleName: role.name, roleType: role.roleType, isSystem: role.isSystem, roleInstituteIdType: role.instituteId?._bsontype || (role.instituteId == null ? "missing-or-null" : typeof role.instituteId), globalSystemReferenceAllowed: !tenantRole && role.isSystem === true, instituteMismatchUsers: mismatch }));
    }
    const duplicateNames = await roles.aggregate([{ $match: { instituteId: { $type: "objectId" } } }, { $group: { _id: { instituteId: "$instituteId", name: "$name" }, count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $count: "groups" }]).toArray();
    const globalDuplicateNames = await roles.aggregate([{ $match: { instituteId: { $in: [null] } } }, { $group: { _id: "$name", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $count: "groups" }]).toArray();
    console.log(JSON.stringify({ summary: true, users: userCount, roles: roleCount, usersMissingOrNullInstituteId: usersMissingInstitute, usersInvalidInstituteId: usersInvalidInstitute, globalRoles: globalRoles, instituteRoles: tenantRoles, assignedRoleReferenceGroups: roleRefGroups.length, orphanedRoleReferenceGroups: orphanGroups.length, malformedAssignedRoleValues: missingRefs, instituteOwnershipMismatchUsers: ownershipMismatchUsers, duplicateInstituteRoleNameGroups: duplicateNames[0]?.groups || 0, duplicateGlobalRoleNameGroups: globalDuplicateNames[0]?.groups || 0 }));
    console.log("SEED_SOURCE: backend/src/seed/seedUsers.js and backend/src/seed/seedPlatformAdmin.js must be reviewed locally; no seed is run by this audit.");
  }
} catch (error) { console.log(`AUDIT_BLOCKED: ${safe(error)}`); process.exitCode = 1; }
finally { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); }
