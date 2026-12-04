
import "dotenv/config";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const safeError = (error) =>
  String(error?.message || error).replace(
    /mongodb(?:\+srv)?:\/\/[^\s]+/gi,
    "[REDACTED CONNECTION STRING]"
  );

const connections = [];

const inspectDatabase = async ({
  label,
  uri,
  required,
}) => {
  if (!uri) {
    const message = `${label}: connection string is not configured.`;

    console.log(`[BLOCKED] ${message}`);

    if (required) {
      process.exitCode = 1;
    }

    return null;
  }

  const client = new mongoose.Mongoose();

  try {
    await client.connect(uri, {
      serverSelectionTimeoutMS: 12000,
      connectTimeoutMS: 12000,
      readPreference: "primary",
    });

    const connection = client.connection;
    const db = connection.db;

    const collections = await db
      .listCollections({}, { nameOnly: true })
      .toArray();

    const collectionNames = collections
      .map((item) => item.name)
      .sort();

    const prefixedCollections = collectionNames.filter(
      (name) => name.startsWith("inst_")
    );

    const standardCollections = collectionNames.filter(
      (name) => !name.startsWith("inst_")
    );

    const [instituteCount, userCount, roleCount] =
      await Promise.all([
        db.collection("institutes")
          .countDocuments()
          .catch(() => null),

        db.collection("users")
          .countDocuments()
          .catch(() => null),

        db.collection("roles")
          .countDocuments()
          .catch(() => null),
      ]);

    const result = {
      label,
      databaseName: db.databaseName,
      host: connection.host,
      collectionCount: collectionNames.length,
      prefixedCollectionCount: prefixedCollections.length,
      standardCollectionCount: standardCollections.length,
      instituteCount,
      userCount,
      roleCount,
      collectionNames,
    };

    connections.push(result);

    console.log("");
    console.log(`========== ${label} ==========`);
    console.log(`Database: ${result.databaseName}`);
    console.log(`Host: ${result.host}`);
    console.log(`Total collections: ${result.collectionCount}`);
    console.log(
      `Institute-prefixed collections: ${result.prefixedCollectionCount}`
    );
    console.log(
      `Other collections: ${result.standardCollectionCount}`
    );
    console.log(
      `institutes documents: ${instituteCount ?? "collection unavailable"}`
    );
    console.log(
      `users documents: ${userCount ?? "collection unavailable"}`
    );
    console.log(
      `roles documents: ${roleCount ?? "collection unavailable"}`
    );

    console.log("");
    console.log("Collection names:");

    for (const name of collectionNames) {
      console.log(`- ${name}`);
    }

    console.log("");
    console.log(`[PASS] ${label} connection and read-only inspection.`);

    return result;
  } catch (error) {
    console.log("");
    console.log(`[FAIL] ${label} inspection failed.`);
    console.log(safeError(error));

    process.exitCode = 1;
    return null;
  } finally {
    if (client.connection.readyState !== 0) {
      await client.disconnect();
    }
  }
};

const main = async () => {
  console.log("==================================================");
  console.log("PHASE 5.5.1 — DATABASE ARCHITECTURE AUDIT");
  console.log("MODE: READ ONLY");
  console.log("No documents or indexes will be changed.");
  console.log("Connection strings and credentials will not be printed.");
  console.log("==================================================");

  const tenantDatabase = await inspectDatabase({
    label: "TENANT / EMS DATABASE (MONGO_URI)",
    uri: process.env.MONGO_URI,
    required: true,
  });

  const platformDatabase = await inspectDatabase({
    label: "PLATFORM DATABASE (PLATFORM_MONGO_URI)",
    uri: process.env.PLATFORM_MONGO_URI,
    required: true,
  });

  console.log("");
  console.log("==================================================");
  console.log("DATABASE ARCHITECTURE COMPARISON");
  console.log("==================================================");

  if (tenantDatabase && platformDatabase) {
    const sameHost =
      tenantDatabase.host === platformDatabase.host;

    const sameDatabase =
      tenantDatabase.databaseName ===
      platformDatabase.databaseName;

    console.log(
      `Same MongoDB host: ${sameHost ? "YES" : "NO"}`
    );

    console.log(
      `Same database name: ${sameDatabase ? "YES" : "NO"}`
    );

    if (sameHost && sameDatabase) {
      console.log(
        "[WARNING] Both connections point to the same host and database name."
      );
      console.log(
        "Platform and tenant data are not separated by database name."
      );
    } else if (sameDatabase) {
      console.log(
        "[WARNING] Database names match. Verify cluster and database isolation."
      );
    } else {
      console.log(
        "[PASS] Platform and tenant database names are different."
      );
    }

    console.log("");
    console.log("TENANT COLLECTION CAPACITY SNAPSHOT");
    console.log(
      `Current database collection count: ${tenantDatabase.collectionCount}`
    );

    console.log(
      "This is a database-level count, not a guaranteed Atlas cluster-wide quota."
    );
  } else {
    console.log(
      "[BLOCKED] Both database connections must be inspected before comparison."
    );

    process.exitCode = 1;
  }

  console.log("");
  console.log("==================================================");
  console.log("PHASE 5.5.1 AUDIT SUMMARY");
  console.log("==================================================");
  console.log("MODE: READ ONLY");
  console.log("NO DATABASE CHANGES");
  console.log("NO INDEX CREATION OR DELETION");
  console.log("NO DOCUMENT INSERT, UPDATE OR DELETE");
  console.log("==================================================");
};

main().catch((error) => {
  console.error("DATABASE AUDIT FAILED:");
  console.error(safeError(error));
  process.exitCode = 1;
});
