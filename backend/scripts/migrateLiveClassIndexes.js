/**
 * EMS — LiveClass Partial Index Migration Script (Phase 4C)
 *
 * PURPOSE:
 *   Safely inspect and migrate `uniq_live_class_provider_room` from a full
 *   unique index to a partial unique index (`providerRoomId: { $type: "string" }`),
 *   and ensure Google Meet partial/provisioning indexes exist.
 *
 * USAGE (from backend/):
 *   node scripts/migrateLiveClassIndexes.js            # Dry-run inspection (default, read-only)
 *   node scripts/migrateLiveClassIndexes.js --apply    # Apply index migration explicitly
 *
 * SAFETY:
 *   - Does NOT run syncIndexes().
 *   - Does NOT drop unrelated indexes.
 *   - Checks for conflicting documents before applying.
 */

import dotenv from "dotenv";
import mongoose from "mongoose";

import LiveClass from "../src/models/LiveClass.js";

dotenv.config();

const shouldApply = process.argv.includes("--apply");

const run = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is required.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  try {
    const collection = LiveClass.collection;
    const existingIndexes = await collection.indexes();

    console.log("Existing LiveClass indexes:");
    for (const idx of existingIndexes) {
      console.log(`- ${idx.name}:`, JSON.stringify({
        key: idx.key,
        unique: Boolean(idx.unique),
        partialFilterExpression: idx.partialFilterExpression || null,
      }));
    }

    const legacyRoomDuplicates = await LiveClass.aggregate([
      { $match: { providerRoomId: { $type: "string" } } },
      {
        $group: {
          _id: { provider: "$provider", providerRoomId: "$providerRoomId" },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ]);

    const jitsiMissingRoom = await LiveClass.countDocuments({
      provider: "jitsi",
      $or: [{ providerRoomId: null }, { providerRoomId: { $exists: false } }],
    });

    const meetSpaceDuplicates = await LiveClass.aggregate([
      { $match: { "googleMeet.spaceName": { $type: "string" } } },
      {
        $group: {
          _id: {
            instituteId: "$instituteId",
            spaceName: "$googleMeet.spaceName",
          },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ]);

    console.log("Conflict check results:", {
      legacyRoomDuplicates: legacyRoomDuplicates.length,
      jitsiMissingRoom,
      meetSpaceDuplicates: meetSpaceDuplicates.length,
    });

    if (
      legacyRoomDuplicates.length > 0 ||
      jitsiMissingRoom > 0 ||
      meetSpaceDuplicates.length > 0
    ) {
      throw new Error(
        "Conflicting LiveClass records detected. Resolve duplicates before applying index migration."
      );
    }

    const roomIdx = existingIndexes.find(
      (idx) => idx.name === "uniq_live_class_provider_room"
    );
    const needsRoomIndexReplace =
      Boolean(roomIdx) &&
      !roomIdx.partialFilterExpression?.providerRoomId;

    if (!shouldApply) {
      console.log(
        `Dry-run complete. needsRoomIndexReplace=${needsRoomIndexReplace}. Pass --apply to execute.`
      );
      return;
    }

    if (needsRoomIndexReplace) {
      console.log("Dropping legacy non-partial uniq_live_class_provider_room...");
      await collection.dropIndex("uniq_live_class_provider_room");
    }

    await collection.createIndex(
      { provider: 1, providerRoomId: 1 },
      {
        unique: true,
        partialFilterExpression: {
          providerRoomId: { $type: "string" },
        },
        name: "uniq_live_class_provider_room",
      }
    );

    await collection.createIndex(
      { instituteId: 1, "googleMeet.spaceName": 1 },
      {
        unique: true,
        partialFilterExpression: {
          "googleMeet.spaceName": { $type: "string" },
        },
        name: "uniq_live_class_institute_google_meet_space",
      }
    );

    await collection.createIndex(
      { instituteId: 1, provider: 1, "googleMeet.provisioningStatus": 1 },
      { name: "idx_live_class_institute_provider_provisioning" }
    );

    console.log("LiveClass index migration applied successfully.");
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error("LiveClass index migration failed:", error.message);
  process.exitCode = 1;
});
