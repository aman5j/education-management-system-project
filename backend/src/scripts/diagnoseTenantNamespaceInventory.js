
import dotenv from "dotenv";
import dns from "node:dns";
import mongoose from "mongoose";
import assert from "node:assert/strict";

import getInstituteModel from "../models/Institute.js";

import {
  TENANT_MODEL_REGISTRY,
  TENANT_MODEL_NAMES,
  getTenantCollectionName,
} from "../config/tenantCollectionRegistry.js";

dotenv.config();

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const EXPECTED_DATABASE = "education_management_system";

const REQUIRED_MODELS = [
  "User",
  "Role",
  "Course",
  "Subject",
];

const PREFIX_PATTERN = /^(inst_[a-f0-9]{24})_(.+)$/i;

const run = async () => {
  console.log("");
  console.log("================================================");
  console.log("TENANT NAMESPACE INVENTORY — READ-ONLY");
  console.log("================================================");

  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing from backend/.env.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    serverSelectionTimeoutMS: 15000,
  });

  const connection = mongoose.connection;

  assert.equal(
    connection.name,
    EXPECTED_DATABASE,
    `Expected ${EXPECTED_DATABASE}, received ${connection.name}`
  );

  console.log("Database:", connection.name);

  const Institute = getInstituteModel(connection);

  const institutes = await Institute.find({})
    .select("_id name slug status provisioningStatus collectionPrefix")
    .lean();

  const rows = await connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();

  const collectionNames = new Set(
    rows.map((item) => item.name)
  );

  const namespaces = new Map();

  for (const collectionName of collectionNames) {
    const match = collectionName.match(PREFIX_PATTERN);

    if (!match) continue;

    const prefix = match[1].toLowerCase();
    const baseCollection = match[2].toLowerCase();

    if (!namespaces.has(prefix)) {
      namespaces.set(prefix, new Set());
    }

    namespaces.get(prefix).add(baseCollection);
  }

  const instituteByPrefix = new Map();

  for (const institute of institutes) {
    const prefix =
      `inst_${String(institute._id).toLowerCase()}`;

    instituteByPrefix.set(prefix, institute);
  }

  const reports = [];

  for (const [prefix, existingBaseCollections] of namespaces) {
    const id = prefix.slice(5);

    const missingModels = [];
    const existingModels = [];

    for (const modelName of TENANT_MODEL_NAMES) {
      const expectedCollection =
        TENANT_MODEL_REGISTRY[modelName];

      if (existingBaseCollections.has(expectedCollection)) {
        existingModels.push(modelName);
      } else {
        missingModels.push(modelName);
      }
    }

    const required = {};

    for (const modelName of REQUIRED_MODELS) {
      const expectedCollection =
        TENANT_MODEL_REGISTRY[modelName];

      required[modelName] =
        existingBaseCollections.has(expectedCollection);
    }

    const institute = instituteByPrefix.get(prefix);

    reports.push({
      prefix,
      id,
      existingCount: existingModels.length,
      missingCount: missingModels.length,
      complete: missingModels.length === 0,
      required,
      institute: institute || null,
      missingModels,
    });
  }

  reports.sort((a, b) => {
    if (a.complete !== b.complete) {
      return a.complete ? -1 : 1;
    }

    return b.existingCount - a.existingCount;
  });

  const completeCount = reports.filter(
    (item) => item.complete
  ).length;

  const hasUserRoleCount = reports.filter(
    (item) =>
      item.required.User &&
      item.required.Role
  ).length;

  const hasCourseSubjectCount = reports.filter(
    (item) =>
      item.required.Course &&
      item.required.Subject
  ).length;

  const fullyHttpReadyCount = reports.filter(
    (item) =>
      item.required.User &&
      item.required.Role &&
      item.required.Course &&
      item.required.Subject
  ).length;

  const mappedCount = reports.filter(
    (item) => Boolean(item.institute)
  ).length;

  console.log("");
  console.log("========== INVENTORY SUMMARY ==========");
  console.log("Central Institute records:", institutes.length);
  console.log("Tenant namespaces found:", reports.length);
  console.log("Registered tenant models:", TENANT_MODEL_NAMES.length);
  console.log("Complete 50-collection namespaces:", completeCount);
  console.log("Namespaces with User + Role:", hasUserRoleCount);
  console.log("Namespaces with Course + Subject:", hasCourseSubjectCount);
  console.log("Namespaces with all four HTTP models:", fullyHttpReadyCount);
  console.log("Namespaces mapped to Institute records:", mappedCount);
  console.log("Unmapped/orphaned namespaces:", reports.length - mappedCount);
  console.log("========================================");

  console.log("");
  console.log("========== NAMESPACE DETAILS ==========");

  for (const item of reports) {
    console.log("");
    console.log("----------------------------------------");
    console.log("Prefix:", item.prefix);
    console.log("Institute ID:", item.id);
    console.log(
      "Central registry:",
      item.institute
        ? `${item.institute.name} (${item.institute.status}/${item.institute.provisioningStatus})`
        : "NO MATCHING INSTITUTE RECORD"
    );
    console.log(
      `Registered collections: ${item.existingCount}/${TENANT_MODEL_NAMES.length}`
    );
    console.log("Missing registered collections:", item.missingCount);
    console.log("Complete:", item.complete ? "YES" : "NO");

    for (const modelName of REQUIRED_MODELS) {
      console.log(
        `${modelName}:`,
        item.required[modelName] ? "EXISTS" : "MISSING"
      );
    }

    if (item.missingModels.length > 0) {
      console.log(
        "Missing models:",
        item.missingModels.join(", ")
      );
    }
  }

  console.log("");
  console.log("========== BEST HTTP TEST CANDIDATES ==========");

  const candidates = reports
    .filter(
      (item) =>
        item.required.User &&
        item.required.Role &&
        item.required.Course &&
        item.required.Subject
    )
    .slice(0, 10);

  if (!candidates.length) {
    console.log("No namespace currently contains all four required collections.");
  } else {
    for (const item of candidates) {
      console.log("");
      console.log("Prefix:", item.prefix);
      console.log("Complete models:", `${item.existingCount}/50`);
      console.log(
        "Central Institute:",
        item.institute
          ? `${item.institute.name} (${item.institute.status}/${item.institute.provisioningStatus})`
          : "Unmapped"
      );
    }
  }

  console.log("");
  console.log("READ-ONLY INVENTORY COMPLETE.");
  console.log("Database writes: 0");
  console.log("Collections created: 0");
  console.log("Collections deleted: 0");
  console.log("Institute records changed: 0");
  console.log("========================================");
};

run()
  .catch((error) => {
    console.error("");
    console.error("TENANT NAMESPACE INVENTORY FAILED");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
