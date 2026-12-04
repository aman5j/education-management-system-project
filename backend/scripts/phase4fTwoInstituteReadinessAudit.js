import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

await import("dotenv/config");
const { default: mongoose } = await import("mongoose");
const safe = (e) => String(e?.message || e).replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[REDACTED_URI]");
if (!process.env.PLATFORM_MONGO_URI) throw new Error("PLATFORM_MONGO_URI is not configured; platform institute readiness cannot be checked.");
const platform = new mongoose.Mongoose();
try {
  await platform.connect(process.env.PLATFORM_MONGO_URI, { serverSelectionTimeoutMS: 12000 });
  const pdb = platform.connection.db;
  const all = await pdb.collection("institutes").find({}, { projection: { name: 1, databaseName: 1, status: 1, provisioningStatus: 1, _id: 1 } }).toArray();
  const ready = all.filter((x) => x.status === "active" && x.provisioningStatus === "ready" && x.databaseName);
  console.log(`PLATFORM_DATABASE=${pdb.databaseName} | institutes=${all.length} | activeReady=${ready.length}`);
  const testUri = process.env.PHASE4F_TEST_MONGO_URI;
  console.log(`ISOLATED_TEST_DATABASE: ${testUri && testUri !== process.env.MONGO_URI && testUri !== process.env.PLATFORM_MONGO_URI ? "CONFIGURED (verify it is disposable and isolated before any regression writes)" : "BLOCKED — configure a distinct PHASE4F_TEST_MONGO_URI before tenant regression"}`);
  if (ready.length < 2) console.log("READINESS: BLOCKED — need two existing institutes with status=active and provisioningStatus=ready; do not create them in production.");
const tenantUri = process.env.MONGO_URI;
if (!tenantUri) { console.log("SHARED_DATABASE_CHECK: BLOCKED — MONGO_URI is not configured for read-only shared-database checks."); process.exitCode = 1; }
  else {
    for (const institute of ready.slice(0, 2)) {
      const tenant = new mongoose.Mongoose();
      try {
        // Option A stores all institutes' records in one shared tenant database.
        // databaseName is retained on Institute for legacy compatibility only.
        await tenant.connect(tenantUri, { serverSelectionTimeoutMS: 10000 });
        const db = tenant.connection.db;
        const [adminUsers, anyUsers, roles] = await Promise.all([
          db.collection("users").countDocuments({ instituteId: institute._id, role: "admin", status: "active" }).catch(() => 0),
          db.collection("users").countDocuments({ instituteId: institute._id }).catch(() => 0),
          db.collection("roles").countDocuments({ instituteId: institute._id }).catch(() => 0),
        ]);
        console.log(JSON.stringify({ instituteId: String(institute._id), status: institute.status, provisioningStatus: institute.provisioningStatus, tenantDatabase: db.databaseName, legacyDatabaseNameIgnored: institute.databaseName, activeAdminUsers: adminUsers, users: anyUsers, roles: roles, safeForProductionWrites: false }));
      } catch (error) { console.log(JSON.stringify({ instituteId: String(institute._id), status: "BLOCKED_SHARED_DATABASE_ACCESS", error: safe(error) })); process.exitCode = 1; }
      finally { if (tenant.connection.readyState !== 0) await tenant.disconnect(); }
    }
    if (ready.length >= 2) console.log("REGRESSION: readiness inspection only. Run writes only against PHASE4F_TEST_MONGO_URI pointing to a verified disposable shared database; never production.");
  }
} catch (error) { console.log(`PLATFORM_AUDIT_BLOCKED: ${safe(error)}`); process.exitCode = 1; }
finally { if (platform.connection.readyState !== 0) await platform.disconnect(); }
