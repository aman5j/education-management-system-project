
const API_BASE_URL = (
  process.env.EMS_API_BASE_URL || "http://localhost:5000"
).replace(/\/+$/, "");

const institutes = [
  {
    name: "IT Learning Institute",
    domain: "education-management-frontend.netlify.app",
  },
  {
    name: "Brightness Classes Institutes",
    domain: "brightnessclasses.netlify.app",
  },
];

const checks = [];

const record = (name, passed, detail) => {
  checks.push({ name, passed });

  console.log(
    `[${passed ? "PASS" : "FAIL"}] ${name}`
  );

  if (detail) console.log(`       ${detail}`);
};

const request = async (path, referer) => {
  return fetch(`${API_BASE_URL}${path}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Referer: referer,
    },
  });
};

const run = async () => {
  console.log("==================================================");
  console.log("PHASE 5.4.2.4 — DOMAIN HTTP REGRESSION");
  console.log("MODE: READ ONLY");
  console.log(`API: ${API_BASE_URL}`);
  console.log("==================================================");

  // --------------------------------------------------
  // 1. REGISTERED TENANT HOSTNAMES
  // --------------------------------------------------

  console.log("");
  console.log("1. REGISTERED DOMAIN RESOLUTION");

  for (const institute of institutes) {
    try {
      const response = await request(
        "/api/institute-settings/public-branding",
        `https://${institute.domain}/`
      );

      const body = await response.json().catch(() => ({}));

      record(
        `${institute.name} hostname is accepted`,
        response.status === 200 && body.success === true,
        `HTTP ${response.status}`
      );
    } catch (error) {
      record(
        `${institute.name} hostname is accepted`,
        false,
        error.message
      );
    }
  }

  // --------------------------------------------------
  // 2. UNKNOWN HOSTNAME
  // --------------------------------------------------

  console.log("");
  console.log("2. UNKNOWN DOMAIN REJECTION");

  try {
    const response = await request(
      "/api/institute-settings/public-branding",
      "https://ems-unknown-domain-regression.invalid/"
    );

    const body = await response.json().catch(() => ({}));

    record(
      "Unknown hostname is rejected",
      response.status === 404 &&
        body.code === "INSTITUTE_NOT_FOUND",
      `HTTP ${response.status}, code: ${body.code || "none"}`
    );
  } catch (error) {
    record(
      "Unknown hostname is rejected",
      false,
      error.message
    );
  }

  // --------------------------------------------------
  // 3. PLATFORM ROUTE SEPARATION
  // --------------------------------------------------

  console.log("");
  console.log("3. PLATFORM AUTHENTICATION SEPARATION");

  try {
    const response = await request(
      "/api/platform/auth/me",
      "https://ems-unknown-domain-regression.invalid/"
    );

    const body = await response.json().catch(() => ({}));

    // The platform route must execute its own authentication
    // and must not be rejected by tenant institute resolution.
    record(
      "Platform route uses platform authentication independently",
      response.status === 401,
      `HTTP ${response.status}, message: ${body.message || "none"}`
    );
  } catch (error) {
    record(
      "Platform route uses platform authentication independently",
      false,
      error.message
    );
  }

  // --------------------------------------------------
  // SUMMARY
  // --------------------------------------------------

  const failures = checks.filter(
    (item) => !item.passed
  );

  console.log("");
  console.log("==================================================");
  console.log("HTTP REGRESSION SUMMARY");
  console.log("==================================================");

  console.log(`Checks: ${checks.length}`);
  console.log(
    `Passed: ${checks.length - failures.length}`
  );
  console.log(`Failed: ${failures.length}`);

  console.log("");
  console.log(
    failures.length === 0
      ? "Domain HTTP regression: PASS"
      : "Domain HTTP regression: FAIL"
  );

  console.log("");
  console.log("MODE: READ ONLY");
  console.log("NO DATABASE CHANGES");
  console.log("==================================================");

  if (failures.length > 0) {
    process.exitCode = 1;
  }
};

run().catch((error) => {
  console.error("HTTP regression could not complete:");
  console.error(error.message);
  process.exitCode = 1;
});
