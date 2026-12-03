import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

await import("dotenv/config");
const { default: mongoose } = await import("mongoose");
if (!process.env.MONGO_URI) throw new Error("MONGO_URI is not configured; no connection attempted.");
try {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 12000 });
  const db = mongoose.connection.db;
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((item) => item.name);
  console.log(`DATABASE: ${db.databaseName}`);
  console.log(`COLLECTION_COUNT: ${names.length}`);
  console.log("ATLAS_CAPACITY: not exposed by standard database commands; verify Atlas cluster tier/limits in Atlas console.");
  for (const name of names) {
    const [count, stats] = await Promise.all([
      db.collection(name).countDocuments(),
      db.command({ collStats: name }).catch(() => null),
    ]);
    console.log(JSON.stringify({ collection: name, documents: count, storageSize: stats?.storageSize ?? null, totalIndexSize: stats?.totalIndexSize ?? null, indexCount: stats ? Object.keys(stats.indexSizes || {}).length : null }));
  }
  console.log("PROVISIONING: no collections or documents created. Two-institute tests require an isolated test database and sufficient Atlas capacity.");
} finally { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); }
