
import dotenv from "dotenv";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

dotenv.config();
mongoose.set("autoIndex", false);

const RESERVED_PATHS = new Set([
  "platform",
  "admin",
  "staff",
  "student",
  "login",
  "forgot-password",
  "reset-password",
  "website",
  "website-preview",
  "resources",
  "certificate-section",
  "contact",
  "verify-receipt",
  "verify-hall-ticket",
  "verify-certificate",
  "unauthorized",
  "api",
]);

const DOMAIN_REGEX =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const normalize = (value) =>
  String(value || "").trim().toLowerCase();

const findDuplicates = (institutes, field) => {
  const groups = new Map();

  for (const institute of institutes) {
    const value = normalize(institute[field]);

    if (!value) continue;

    if (!groups.has(value)) {
      groups.set(value, []);
    }

    groups.get(value).push({
      name: institute.name,
      instituteId: String(institute._id),
      value,
    });
  }

  return [...groups.entries()]
    .filter(([, records]) => records.length > 1)
    .map(([value, records]) => ({
      value,
      institutes: records,
    }));
};

const runAudit = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const { default: getInstituteModel } = await import(
    "../src/models/Institute.js"
  );

  const Institute = getInstituteModel(mongoose.connection);

  const institutes = await Institute.find({})
    .select(
      "_id name slug domain status provisioningStatus"
    )
    .sort({ createdAt: 1 })
    .lean();

  console.log("\n================================================");
  console.log("PHASE 5.4.1 — DOMAIN REGISTRY AUDIT");
  console.log("MODE: READ ONLY");
  console.log("================================================");

  console.log(`Database: ${mongoose.connection.name}`);
  console.log(`Registered institutes: ${institutes.length}`);

  const reports = institutes.map((institute) => {
    const slug = normalize(institute.slug);
    const domain = normalize(institute.domain);

    return {
      instituteId: String(institute._id),
      instituteName: institute.name,
      slug,
      domain: domain || "(not configured)",
      status: institute.status,
      provisioningStatus: institute.provisioningStatus,
      slugValid:
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug),
      reservedSlug: RESERVED_PATHS.has(slug),
      domainValid:
        !domain || DOMAIN_REGEX.test(domain),
    };
  });

  console.log("\n1. INSTITUTE ROUTING REGISTRY");
  console.table(reports);

  const duplicateSlugs = findDuplicates(
    institutes,
    "slug"
  );

  const duplicateDomains = findDuplicates(
    institutes,
    "domain"
  );

  const invalidSlugs = reports.filter(
    (item) => !item.slugValid
  );

  const reservedSlugs = reports.filter(
    (item) => item.reservedSlug
  );

  const invalidDomains = reports.filter(
    (item) => !item.domainValid
  );

  const missingDomains = reports.filter(
    (item) => !normalize(item.domain)
  );

  console.log("\n2. DUPLICATE SLUGS");
  console.log(
    duplicateSlugs.length
      ? duplicateSlugs
      : "None found"
  );

  console.log("\n3. DUPLICATE DOMAINS");
  console.log(
    duplicateDomains.length
      ? duplicateDomains
      : "None found"
  );

  console.log("\n4. INVALID SLUGS");
  console.log(
    invalidSlugs.length
      ? invalidSlugs
      : "None found"
  );

  console.log("\n5. RESERVED URL PATH CONFLICTS");
  console.log(
    reservedSlugs.length
      ? reservedSlugs
      : "None found"
  );

  console.log("\n6. INVALID DOMAINS");
  console.log(
    invalidDomains.length
      ? invalidDomains
      : "None found"
  );

  console.log("\n7. INSTITUTES WITHOUT CUSTOM DOMAIN");
  console.log(
    missingDomains.length
      ? missingDomains.map((item) => ({
          instituteName: item.instituteName,
          slug: item.slug,
        }))
      : "None"
  );

  const blockers = [];

  if (duplicateSlugs.length) {
    blockers.push("Duplicate institute slugs");
  }

  if (duplicateDomains.length) {
    blockers.push("Duplicate configured domains");
  }

  if (invalidSlugs.length) {
    blockers.push("Invalid institute slugs");
  }

  if (reservedSlugs.length) {
    blockers.push("Reserved URL path conflicts");
  }

  if (invalidDomains.length) {
    blockers.push("Invalid domain hostnames");
  }

  console.log("\n================================================");
  console.log("PHASE 5.4.1 AUDIT SUMMARY");
  console.log("================================================");

  console.log({
    registeredInstitutes: institutes.length,
    duplicateSlugs: duplicateSlugs.length,
    duplicateDomains: duplicateDomains.length,
    invalidSlugs: invalidSlugs.length,
    reservedSlugConflicts: reservedSlugs.length,
    invalidDomains: invalidDomains.length,
    institutesWithoutCustomDomain:
      missingDomains.length,
    blockers,
    mode: "READ ONLY",
  });

  console.log(
    blockers.length === 0
      ? "\nRegistry validation: PASS"
      : "\nRegistry validation: BLOCKED"
  );

  console.log(
    "\nNOTE: Missing custom domains are not a blocker for path-based Netlify routing."
  );

  console.log(
    "This audit does not create indexes or modify institute records."
  );

  console.log("NO DATABASE CHANGES.");
};

try {
  await runAudit();
} catch (error) {
  console.error("\nPhase 5.4.1 audit failed:");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
