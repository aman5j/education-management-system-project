import "dotenv/config";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const EXPECTED_DATABASE = "education_management_system";

const MB = 1024 * 1024;
const GB = 1024 * MB;

const COLLECTION_WARNING_LIMIT = Number(
  process.env.DB_COLLECTION_WARNING_LIMIT || 0
);

const safeError = (error) =>
  String(error?.message || error).replace(
    /mongodb(?:\+srv)?:\/\/[^\s]+/gi,
    "[REDACTED CONNECTION STRING]"
  );

const formatBytes = (bytes = 0) => {
  if (!Number.isFinite(bytes)) return "N/A";

  if (bytes >= GB) {
    return `${(bytes / GB).toFixed(2)} GB`;
  }

  if (bytes >= MB) {
    return `${(bytes / MB).toFixed(2)} MB`;
  }

  return `${(bytes / 1024).toFixed(2)} KB`;
};

const formatNumber = (value = 0) =>
  Number(value || 0).toLocaleString("en-IN");

const printLine = () => {
  console.log(
    "------------------------------------------------------------"
  );
};

const safeCollectionStats = async (db, collectionName) => {
  try {
    return await db.command({
      collStats: collectionName,
      scale: 1,
    });
  } catch (error) {
    return {
      unavailable: true,
      error: safeError(error),
    };
  }
};

const safeIndexes = async (db, collectionName) => {
  try {
    return await db
      .collection(collectionName)
      .listIndexes()
      .toArray();
  } catch (error) {
    return {
      unavailable: true,
      error: safeError(error),
    };
  }
};

const main = async () => {
  console.log("============================================================");
  console.log("PHASE 5.5.2 — DATABASE HEALTH AND CAPACITY AUDIT");
  console.log("MODE: READ ONLY");
  console.log("============================================================");

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  const connection = mongoose.createConnection(
    process.env.MONGO_URI,
    {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
      readPreference: "primary",
    }
  );

  try {
    await connection.asPromise();

    const db = connection.db;

    if (db.databaseName !== EXPECTED_DATABASE) {
      throw new Error(
        `Expected ${EXPECTED_DATABASE}, connected to ${db.databaseName}.`
      );
    }

    console.log(`Database: ${db.databaseName}`);
    console.log(`Connected host: ${connection.host}`);
    console.log("Connection status: Connected");
    console.log("");

    // --------------------------------------------------
    // DATABASE-LEVEL STATISTICS
    // --------------------------------------------------

    const databaseStats = await db.stats({
      scale: 1,
    });

    const collectionInfo = await db
      .listCollections({}, { nameOnly: true })
      .toArray();

    const collectionNames = collectionInfo
      .map((item) => item.name)
      .filter((name) => !name.startsWith("system."))
      .sort();

    console.log("DATABASE STATISTICS");
    printLine();

    console.log(
      `Collections: ${formatNumber(databaseStats.collections)}`
    );

    console.log(
      `Views: ${formatNumber(databaseStats.views)}`
    );

    console.log(
      `Objects/documents: ${formatNumber(databaseStats.objects)}`
    );

    console.log(
      `Data size: ${formatBytes(databaseStats.dataSize)}`
    );

    console.log(
      `Storage size: ${formatBytes(databaseStats.storageSize)}`
    );

    console.log(
      `Index size: ${formatBytes(databaseStats.indexSize)}`
    );

    console.log(
      `Total database size (storage + indexes): ${formatBytes(
        (databaseStats.storageSize || 0) +
        (databaseStats.indexSize || 0)
      )}`
    );

    console.log("");

    // --------------------------------------------------
    // SERVER INFORMATION
    // --------------------------------------------------

    console.log("SERVER INFORMATION");
    printLine();

    try {
      const hello = await db.admin().command({
        hello: 1,
      });

      console.log(
        `Topology: ${
          hello.setName
            ? "Replica set"
            : hello.msg === "isdbgrid"
              ? "Sharded cluster"
              : "Standalone or other"
        }`
      );

      console.log(
        `Replica set: ${hello.setName || "N/A"}`
      );

      console.log(
        `Primary: ${hello.primary || "N/A"}`
      );

      console.log(
        `Replica set members: ${
          Array.isArray(hello.hosts)
            ? hello.hosts.length
            : "N/A"
        }`
      );
    } catch (error) {
      console.log(
        `[INFO] Server topology details unavailable: ${safeError(error)}`
      );
    }

    try {
      const buildInfo = await db.admin().command({
        buildInfo: 1,
      });

      console.log(
        `MongoDB server version: ${buildInfo.version || "N/A"}`
      );
    } catch (error) {
      console.log(
        `[INFO] Server version unavailable: ${safeError(error)}`
      );
    }

    console.log("");

    // --------------------------------------------------
    // COLLECTION-LEVEL STATISTICS
    // --------------------------------------------------

    console.log("COLLECTION HEALTH DETAILS");
    printLine();

    const results = [];

    for (const collectionName of collectionNames) {
      const [stats, indexes] = await Promise.all([
        safeCollectionStats(db, collectionName),
        safeIndexes(db, collectionName),
      ]);

      const collection = db.collection(collectionName);

      const documentCount = await collection
        .estimatedDocumentCount()
        .catch(() => null);

      const indexList = Array.isArray(indexes)
        ? indexes
        : [];

      const indexCount = indexList.length;

      const indexSize = stats.unavailable
        ? null
        : stats.totalIndexSize ?? 0;

      const storageSize = stats.unavailable
        ? null
        : stats.storageSize ?? 0;

      const dataSize = stats.unavailable
        ? null
        : stats.size ?? 0;

      const status = stats.unavailable
        ? "STATS_UNAVAILABLE"
        : documentCount === 0
          ? "EMPTY"
          : "AVAILABLE";

      const result = {
        collection: collectionName,
        documents: documentCount,
        dataSize,
        storageSize,
        indexSize,
        indexCount,
        status,
      };

      results.push(result);

      console.log(
        `${collectionName} | ` +
        `documents=${documentCount ?? "N/A"} | ` +
        `data=${formatBytes(dataSize ?? 0)} | ` +
        `storage=${formatBytes(storageSize ?? 0)} | ` +
        `indexes=${indexCount} | ` +
        `indexSize=${formatBytes(indexSize ?? 0)} | ` +
        `status=${status}`
      );
    }

    // --------------------------------------------------
    // LARGEST COLLECTIONS
    // --------------------------------------------------

    console.log("");
    console.log("TOP 10 COLLECTIONS BY STORAGE SIZE");
    printLine();

    const largestCollections = [...results]
      .filter((item) => item.storageSize !== null)
      .sort((a, b) => b.storageSize - a.storageSize)
      .slice(0, 10);

    for (const item of largestCollections) {
      console.log(
        `${item.collection} | ` +
        `storage=${formatBytes(item.storageSize)} | ` +
        `documents=${formatNumber(item.documents)}`
      );
    }

    // --------------------------------------------------
    // INDEX SUMMARY
    // --------------------------------------------------

    console.log("");
    console.log("INDEX SUMMARY");
    printLine();

    const availableIndexCounts = results.reduce(
      (sum, item) => sum + item.indexCount,
      0
    );

    const unavailableStats = results.filter(
      (item) => item.status === "STATS_UNAVAILABLE"
    ).length;

    const emptyCollections = results.filter(
      (item) => item.status === "EMPTY"
    ).length;

    console.log(
      `Total indexes discovered: ${formatNumber(
        availableIndexCounts
      )}`
    );

    console.log(
      `Empty collections: ${formatNumber(emptyCollections)}`
    );

    console.log(
      `Collections with unavailable statistics: ${formatNumber(
        unavailableStats
      )}`
    );

    // --------------------------------------------------
    // CAPACITY WARNING
    // --------------------------------------------------

    console.log("");
    console.log("CAPACITY CHECK");
    printLine();

    console.log(
      `Current collection count: ${collectionNames.length}`
    );

    if (COLLECTION_WARNING_LIMIT > 0) {
      const remaining =
        COLLECTION_WARNING_LIMIT - collectionNames.length;

      console.log(
        `Configured warning threshold: ${COLLECTION_WARNING_LIMIT}`
      );

      console.log(
        `Remaining before configured threshold: ${remaining}`
      );

      if (remaining <= 0) {
        console.log("[WARNING] Collection threshold reached.");
      } else if (remaining <= 25) {
        console.log("[WARNING] Close to configured threshold.");
      } else {
        console.log("[PASS] Below configured threshold.");
      }
    } else {
      console.log(
        "No collection warning threshold configured."
      );

      console.log(
        "Atlas plan and cluster-wide limits are not established by this database audit."
      );
    }

    console.log("");
    console.log("============================================================");
    console.log("PHASE 5.5.2 AUDIT SUMMARY");
    console.log("============================================================");
    console.log("MODE: READ ONLY");
    console.log("NO DOCUMENTS INSERTED");
    console.log("NO DOCUMENTS UPDATED");
    console.log("NO DOCUMENTS DELETED");
    console.log("NO INDEXES CREATED OR DELETED");
    console.log("NO COLLECTIONS CREATED OR DELETED");
    console.log("============================================================");
  } finally {
    if (connection.readyState !== 0) {
      await connection.close();
    }
  }
};

main().catch((error) => {
  console.error("");
  console.error("DATABASE HEALTH AUDIT FAILED:");
  console.error(safeError(error));
  process.exitCode = 1;
});