import mongoose from "mongoose";
import { pathToFileURL } from "url";
import dns from "node:dns";

const OBSOLETE_INDEX_NAME = "uniq_document_verification_per_record";
const OBSOLETE_KEY_PATTERN = {
  instituteId: 1,
  documentType: 1,
  documentId: 1,
};

const REPLACEMENT_INDEXES = [
  {
    name: "uniq_document_verification_per_record_issuance",
    key: {
      instituteId: 1,
      documentType: 1,
      documentId: 1,
      issuanceId: 1,
    },
    options: {
      unique: true,
      name: "uniq_document_verification_per_record_issuance",
    },
  },
  {
    name: "uniq_document_verification_per_issuance",
    key: {
      instituteId: 1,
      issuanceId: 1,
    },
    options: {
      unique: true,
      name: "uniq_document_verification_per_issuance",
      partialFilterExpression: {
        issuanceId: { $type: "objectId" },
      },
    },
  },
];

const sameKeyOrder = (left = {}, right = {}) => {
  const leftEntries = Object.entries(left);
  const rightEntries = Object.entries(right);
  return (
    leftEntries.length === rightEntries.length &&
    leftEntries.every(
      ([field, dir], idx) =>
        rightEntries[idx]?.[0] === field && rightEntries[idx]?.[1] === dir
    )
  );
};

/**
 * Safely migrate DocumentVerification indexes to support issuance-specific QR tokens
 * while preserving all existing legacy verification records.
 *
 * Idempotent: safe to run multiple times.
 */
export const migrateDocumentVerificationIndexes = async (
  collection = mongoose.connection.collection("documentverifications")
) => {
  const existingCollections = await collection.db
    ?.listCollections?.({ name: collection.collectionName })
    .toArray();

  if (existingCollections && existingCollections.length === 0) {
    return {
      collectionExists: false,
      totalDocumentsBefore: 0,
      totalDocumentsAfter: 0,
      createdIndexes: [],
      droppedObsoleteIndex: false,
      indexesAfter: [],
    };
  }

  const totalDocumentsBefore = await collection.countDocuments({});
  const indexesBefore = await collection.indexes();
  const createdIndexes = [];

  for (const spec of REPLACEMENT_INDEXES) {
    const byName = indexesBefore.find((idx) => idx.name === spec.name);
    if (byName) {
      if (
        !sameKeyOrder(byName.key, spec.key) ||
        byName.unique !== true
      ) {
        throw new Error(
          `Index conflict: "${spec.name}" exists with unexpected definition ${JSON.stringify(
            byName
          )}.`
        );
      }
      continue;
    }

    const equivalent = indexesBefore.find(
      (idx) => sameKeyOrder(idx.key, spec.key) && idx.unique === true
    );
    if (equivalent) {
      continue;
    }

    await collection.createIndex(spec.key, spec.options);
    createdIndexes.push(spec.name);
  }

  let droppedObsoleteIndex = false;
  const obsoleteIndex = indexesBefore.find(
    (idx) =>
      idx.name === OBSOLETE_INDEX_NAME &&
      sameKeyOrder(idx.key, OBSOLETE_KEY_PATTERN) &&
      idx.unique === true
  );

  if (obsoleteIndex) {
    await collection.dropIndex(OBSOLETE_INDEX_NAME);
    droppedObsoleteIndex = true;
  }

  const [indexesAfter, totalDocumentsAfter] = await Promise.all([
    collection.indexes(),
    collection.countDocuments({}),
  ]);

  if (totalDocumentsAfter !== totalDocumentsBefore) {
    throw new Error(
      `Document count changed unexpectedly during migration (${totalDocumentsBefore} -> ${totalDocumentsAfter}).`
    );
  }

  return {
    collectionExists: true,
    totalDocumentsBefore,
    totalDocumentsAfter,
    createdIndexes,
    droppedObsoleteIndex,
    indexesAfter: indexesAfter.map((idx) => idx.name),
  };
};

const runCli = async () => {
  await import("dotenv/config");
  dns.setServers(["1.1.1.1", "8.8.8.8"]);

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    throw new Error("MONGO_URI environment variable is required.");
  }

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  try {
    const summary = await migrateDocumentVerificationIndexes(
      mongoose.connection.collection("documentverifications")
    );
    console.log(
      "DocumentVerification index migration complete:",
      JSON.stringify(summary, null, 2)
    );
  } finally {
    await mongoose.disconnect();
  }
};

const isMain =
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  runCli().catch((error) => {
    console.error("DocumentVerification index migration failed:", error.message);
    process.exitCode = 1;
  });
}
