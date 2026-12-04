
import "dotenv/config";
import mongoose from "mongoose";
import crypto from "node:crypto";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const safeError = (error) =>
  String(error?.message || error).replace(
    /mongodb(?:\+srv)?:\/\/[^\s]+/gi,
    "[REDACTED]"
  );

const fingerprint = (value) =>
  crypto
    .createHash("sha256")
    .update(String(value || ""))
    .digest("hex")
    .slice(0, 12);

const inspect = async (label, uri) => {
  if (!uri) {
    throw new Error(`${label} URI is missing.`);
  }

  const client = new mongoose.Mongoose();

  try {
    await client.connect(uri, {
      serverSelectionTimeoutMS: 12000,
    });

    const admin = client.connection.db.admin();

    const [hello, buildInfo] = await Promise.all([
      admin.command({ hello: 1 }),
      admin.command({ buildInfo: 1 }),
    ]);

    const db = client.connection.db;

    return {
      label,
      database: db.databaseName,
      host: client.connection.host,
      topologySetName: hello.setName || null,
      topologyMessage: hello.msg || null,
      primary: hello.primary || null,
      replicaSetHosts: (hello.hosts || []).slice().sort(),
      serverVersion: buildInfo.version || "unknown",
      clusterFingerprint: fingerprint(
        hello.setName ||
        hello.msg ||
        client.connection.host
      ),
    };
  } finally {
    if (client.connection.readyState !== 0) {
      await client.disconnect();
    }
  }
};

const main = async () => {
  console.log("==================================================");
  console.log("PHASE 5.5.1A — DATABASE IDENTITY COMPARISON");
  console.log("MODE: READ ONLY");
  console.log("==================================================");

  const tenant = await inspect(
    "TENANT",
    process.env.MONGO_URI
  );

  const platform = await inspect(
    "PLATFORM",
    process.env.PLATFORM_MONGO_URI
  );

  for (const result of [tenant, platform]) {
    console.log("");
    console.log(`--- ${result.label} ---`);
    console.log(`Database: ${result.database}`);
    console.log(`Connected host: ${result.host}`);
    console.log(`Replica set: ${result.topologySetName || "N/A"}`);
    console.log(`Topology: ${result.topologyMessage || "Replica set"}`);
    console.log(`Primary: ${result.primary || "N/A"}`);
    console.log(`Server version: ${result.serverVersion}`);
    console.log(
      `Cluster fingerprint: ${result.clusterFingerprint}`
    );
    console.log("Replica set members:");

    for (const host of result.replicaSetHosts) {
      console.log(`- ${host}`);
    }
  }

  console.log("");
  console.log("==================================================");
  console.log("COMPARISON");
  console.log("==================================================");

  console.log(
    `Same database name: ${tenant.database === platform.database}`
  );

  console.log(
    `Same replica set name: ${
      tenant.topologySetName === platform.topologySetName
    }`
  );

  console.log(
    `Same primary: ${tenant.primary === platform.primary}`
  );

  console.log(
    `Same cluster fingerprint: ${
      tenant.clusterFingerprint === platform.clusterFingerprint
    }`
  );

  console.log("");
  console.log("This is an identity comparison, not a security audit.");
  console.log("No documents or indexes were changed.");
  console.log("==================================================");
};

main().catch((error) => {
  console.error("IDENTITY COMPARISON BLOCKED:");
  console.error(safeError(error));
  process.exitCode = 1;
});
