
import "dotenv/config";
import mongoose from "mongoose";
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const DOMAIN_REGEX =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const VALID_VERIFICATION_STATUSES = [
  "not_started",
  "pending",
  "verified",
];

const failures = [];
const warnings = [];

const pass = (message) => {
  console.log(`[PASS] ${message}`);
};

const fail = (message) => {
  console.log(`[FAIL] ${message}`);
  failures.push(message);
};

const warn = (message) => {
  console.log(`[WARN] ${message}`);
  warnings.push(message);
};

const groupDuplicates = (items, getValue) => {
  const groups = new Map();

  for (const item of items) {
    const value = getValue(item);

    if (!value) continue;

    const key = String(value).trim().toLowerCase();

    if (!groups.has(key)) {
      groups.set(key, []);
    }

    groups.get(key).push(item);
  }

  return [...groups.entries()].filter(
    ([, records]) => records.length > 1
  );
};

const runAudit = async () => {
  console.log("==================================================");
  console.log("PHASE 5.4.2.4 — DOMAIN RESOLUTION AUDIT");
  console.log("MODE: READ ONLY");
  console.log("==================================================");

  if (!process.env.MONGO_URI) {
    throw new Error(
      "MONGO_URI is missing from the backend environment."
    );
  }

  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: 10000,
  });

  const db = mongoose.connection.db;

  console.log(`Database: ${db.databaseName}`);
  console.log("Collection: institutes");
  console.log("");

  // Raw collection access avoids Mongoose model initialization
  // and automatic index creation during this read-only audit.
  const collection = db.collection("institutes");

  const institutes = await collection
    .find(
      {},
      {
        projection: {
          name: 1,
          slug: 1,
          domain: 1,
          status: 1,
          provisioningStatus: 1,
          domainVerificationStatus: 1,
          domainVerificationTokenHash: 1,
          domainVerificationRequestedAt: 1,
          domainVerifiedAt: 1,
        },
      }
    )
    .toArray();

  console.log(`Registered institutes: ${institutes.length}`);
  console.log("");

  if (institutes.length === 0) {
    fail("No institute records were found.");
  }

  // --------------------------------------------------
  // 1. SLUG VALIDATION
  // --------------------------------------------------

  console.log("1. INSTITUTE SLUG AUDIT");

  for (const institute of institutes) {
    const slug = String(institute.slug || "");

    if (!SLUG_REGEX.test(slug)) {
      fail(
        `Invalid slug for ${institute.name || institute._id}`
      );
    }
  }

  const duplicateSlugs = groupDuplicates(
    institutes,
    (item) => item.slug
  );

  if (duplicateSlugs.length > 0) {
    for (const [slug, records] of duplicateSlugs) {
      fail(
        `Duplicate slug "${slug}" used by ${records.length} institutes.`
      );
    }
  } else {
    pass("No duplicate institute slugs.");
  }

  // --------------------------------------------------
  // 2. DOMAIN VALIDATION
  // --------------------------------------------------

  console.log("");
  console.log("2. DOMAIN REGISTRY AUDIT");

  const institutesWithDomains = institutes.filter(
    (item) =>
      typeof item.domain === "string" &&
      item.domain.trim() !== ""
  );

  for (const institute of institutesWithDomains) {
    const domain = institute.domain.trim().toLowerCase();

    if (domain !== institute.domain) {
      fail(
        `Domain is not normalized for ${institute.name || institute._id}.`
      );
    }

    if (!DOMAIN_REGEX.test(domain)) {
      fail(
        `Invalid domain hostname for ${institute.name || institute._id}.`
      );
    }

    console.log(
      `Institute: ${institute.name || institute._id}`
    );
    console.log(`Domain: ${domain}`);
    console.log(`Institute ID: ${institute._id}`);
    console.log("");
  }

  const duplicateDomains = groupDuplicates(
    institutesWithDomains,
    (item) => item.domain
  );

  if (duplicateDomains.length > 0) {
    for (const [domain, records] of duplicateDomains) {
      fail(
        `Duplicate domain "${domain}" used by ${records.length} institutes.`
      );
    }
  } else {
    pass("No duplicate registered domains.");
  }

  // --------------------------------------------------
  // 3. EXACT DOMAIN RESOLUTION
  // --------------------------------------------------

  console.log("");
  console.log("3. EXACT DOMAIN RESOLUTION AUDIT");

  for (const institute of institutesWithDomains) {
    const domain = institute.domain.toLowerCase();

    // This matches the exact lookup used by
    // resolveInstitute.middleware.js.
    const matches = await collection
      .find({ domain })
      .toArray();

    if (matches.length !== 1) {
      fail(
        `${domain} resolved to ${matches.length} institute records; expected exactly one.`
      );

      continue;
    }

    if (
      String(matches[0]._id) !== String(institute._id)
    ) {
      fail(
        `${domain} resolved to an unexpected institute ID.`
      );

      continue;
    }

    pass(
      `${domain} resolves to ${institute.name || institute._id}.`
    );
  }

  // --------------------------------------------------
  // 4. VERIFICATION STATE AUDIT
  // --------------------------------------------------

  console.log("");
  console.log("4. DOMAIN VERIFICATION STATE AUDIT");

  for (const institute of institutesWithDomains) {
    const status =
      institute.domainVerificationStatus || "not_started";

    const hasTokenHash = Boolean(
      institute.domainVerificationTokenHash
    );

    const hasRequestedAt = Boolean(
      institute.domainVerificationRequestedAt
    );

    const hasVerifiedAt = Boolean(
      institute.domainVerifiedAt
    );

    if (!VALID_VERIFICATION_STATUSES.includes(status)) {
      fail(
        `Invalid verification status for ${institute.name || institute._id}.`
      );

      continue;
    }

    if (status === "pending") {
      if (!hasTokenHash) {
        fail(
          `Pending domain has no verification token hash: ${institute.name || institute._id}.`
        );
      }

      if (!hasRequestedAt) {
        fail(
          `Pending domain has no request timestamp: ${institute.name || institute._id}.`
        );
      }

      if (hasVerifiedAt) {
        fail(
          `Pending domain unexpectedly has a verified timestamp: ${institute.name || institute._id}.`
        );
      }

      if (hasTokenHash && hasRequestedAt && !hasVerifiedAt) {
        pass(
          `${institute.name || institute._id}: pending state is consistent.`
        );
      }
    }

    if (status === "verified") {
      if (hasTokenHash) {
        fail(
          `Verified domain still has a token hash: ${institute.name || institute._id}.`
        );
      }

      if (!hasVerifiedAt) {
        fail(
          `Verified domain has no verified timestamp: ${institute.name || institute._id}.`
        );
      }

      if (!hasTokenHash && hasVerifiedAt) {
        pass(
          `${institute.name || institute._id}: verified state is consistent.`
        );
      }
    }

    if (status === "not_started") {
      if (hasTokenHash || hasRequestedAt || hasVerifiedAt) {
        fail(
          `Not-started domain has unexpected verification data: ${institute.name || institute._id}.`
        );
      } else {
        pass(
          `${institute.name || institute._id}: not-started state is consistent.`
        );
      }
    }
  }

  // --------------------------------------------------
  // 5. INSTITUTE IDENTITY CHECK
  // --------------------------------------------------

  console.log("");
  console.log("5. INSTITUTE IDENTITY AUDIT");

  const uniqueIds = new Set(
    institutes.map((item) => String(item._id))
  );

  if (uniqueIds.size !== institutes.length) {
    fail("Duplicate institute IDs were found.");
  } else {
    pass("Every institute has a unique database ID.");
  }

  // --------------------------------------------------
  // FINAL SUMMARY
  // --------------------------------------------------

  console.log("");
  console.log("==================================================");
  console.log("PHASE 5.4.2.4 — AUDIT SUMMARY");
  console.log("==================================================");

  console.log(`Institutes checked: ${institutes.length}`);
  console.log(`Domains checked: ${institutesWithDomains.length}`);
  console.log(`Warnings: ${warnings.length}`);
  console.log(`Failures: ${failures.length}`);

  if (failures.length === 0) {
    console.log("");
    console.log("Registry resolution audit: PASS");
  } else {
    console.log("");
    console.log("Registry resolution audit: FAIL");

    failures.forEach((message, index) => {
      console.log(`${index + 1}. ${message}`);
    });
  }

  if (warnings.length > 0) {
    console.log("");
    console.log("Warnings:");

    warnings.forEach((message, index) => {
      console.log(`${index + 1}. ${message}`);
    });
  }

  console.log("");
  console.log("MODE: READ ONLY");
  console.log("NO DATABASE CHANGES");
  console.log("==================================================");

  if (failures.length > 0) {
    process.exitCode = 1;
  }
};

try {
  await runAudit();
} catch (error) {
  console.error("");
  console.error("AUDIT COULD NOT COMPLETE");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
