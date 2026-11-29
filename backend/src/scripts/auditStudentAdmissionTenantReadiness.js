
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, "../..");

const files = [
  "src/controllers/student.controller.js",
  "src/routes/student.routes.js",
  "src/controllers/studentImport.controller.js",
  "src/controllers/admission.controller.js",
  "src/routes/admission.routes.js",
  "src/models/schemas/Student.schema.js",
  "src/models/schemas/StudentAdmission.schema.js",
  "src/models/schemas/Batch.schema.js",
  "src/controllers/batch.controller.js",
  "src/controllers/tenantBatch.controller.js",
  "src/routes/tenantBatch.routes.js",
  "src/middleware/tenantModelContext.middleware.js",
  "src/services/tenantModelAccessor.js",
  "src/services/tenantModelFactory.js",
];

const readFile = (relativePath) => {
  const absolutePath = path.join(backendRoot, relativePath);

  if (!fs.existsSync(absolutePath)) {
    return null;
  }

  return fs.readFileSync(absolutePath, "utf8");
};

const extractImports = (source = "") => {
  return [
    ...source.matchAll(
      /^\s*import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["'];?/gm
    ),
  ].map((match) => match[1]);
};

const extractExports = (source = "") => {
  return [
    ...source.matchAll(
      /^\s*export\s+(?:const|async function|function|class)\s+([A-Za-z0-9_$]+)/gm
    ),
  ].map((match) => match[1]);
};

const report = [];

console.log("\n==============================================");
console.log("PHASE 4E — BATCH 4A");
console.log("STUDENT & ADMISSIONS TENANT READINESS AUDIT");
console.log("==============================================\n");

for (const relativePath of files) {
  const source = readFile(relativePath);

  if (!source) {
    report.push({
      file: relativePath,
      status: "MISSING",
    });

    console.log(`MISSING: ${relativePath}`);
    continue;
  }

  const imports = extractImports(source);
  const exports = extractExports(source);

  report.push({
    file: relativePath,
    status: "FOUND",
    imports,
    exports,
  });

  console.log(`\nFILE: ${relativePath}`);
  console.log("Imports:");

  for (const item of imports) {
    console.log(`  - ${item}`);
  }

  if (exports.length) {
    console.log("Exports:");

    for (const item of exports) {
      console.log(`  - ${item}`);
    }
  }
}

const studentSchema =
  readFile("src/models/schemas/Student.schema.js") || "";

const admissionSchema =
  readFile("src/models/schemas/StudentAdmission.schema.js") || "";

const legacyBatchController =
  readFile("src/controllers/batch.controller.js") || "";

const tenantBatchController =
  readFile("src/controllers/tenantBatch.controller.js") || "";

const studentController =
  readFile("src/controllers/student.controller.js") || "";

const admissionController =
  readFile("src/controllers/admission.controller.js") || "";

const studentRoutes =
  readFile("src/routes/student.routes.js") || "";

const admissionRoutes =
  readFile("src/routes/admission.routes.js") || "";

console.log("\n==============================================");
console.log("IMPORTANT COMPATIBILITY FINDINGS");
console.log("==============================================\n");

const checks = [
  {
    name: "Student schema declares batch_id",
    passed: /\bbatch_id\s*:/.test(studentSchema),
    detail: "Check whether Student has a direct Batch reference.",
  },
  {
    name: "Student schema has rollNo",
    passed: /\brollNo\s*:/.test(studentSchema),
    detail: "Existing roll number field must be preserved.",
  },
  {
    name: "Student schema has profileImage",
    passed: /\bprofileImage\s*:/.test(studentSchema),
    detail: "Profile image field must be preserved.",
  },
  {
    name: "Student schema has signature",
    passed: /\bsignature\s*:/.test(studentSchema),
    detail: "Signature field must be preserved.",
  },
  {
    name: "Admission schema has student_id",
    passed: /\bstudent_id\s*:/.test(admissionSchema),
    detail: "Admission-to-Student relationship.",
  },
  {
    name: "Admission schema has course_id",
    passed: /\bcourse_id\s*:/.test(admissionSchema),
    detail: "Admission-to-Course relationship.",
  },
  {
    name: "Admission schema has batch_id",
    passed: /\bbatch_id\s*:/.test(admissionSchema),
    detail: "Admission-to-Batch relationship.",
  },
  {
    name: "Legacy Batch controller uses Student.batch_id",
    passed: /Student\.(?:countDocuments|aggregate|find|exists)\s*\(\s*\{[^}]*batch_id/s.test(
      legacyBatchController
    ),
    detail: "Legacy seat-count compatibility requires review.",
  },
  {
    name: "Tenant Batch controller uses StudentAdmission",
    passed: /getTenantModel\s*\(\s*["']StudentAdmission["']\s*\)/.test(
      tenantBatchController
    ),
    detail: "Tenant Batch occupancy should use admissions.",
  },
  {
    name: "Student controller imports global models",
    passed: /^\s*import\s+.*from\s+["']\.\.\/models\//m.test(
      studentController
    ),
    detail: "These imports must be replaced during tenant migration.",
  },
  {
    name: "Admission controller imports global models",
    passed: /^\s*import\s+.*from\s+["']\.\.\/models\//m.test(
      admissionController
    ),
    detail: "These imports must be replaced during tenant migration.",
  },
  {
    name: "Student routes currently use legacy authentication",
    passed: /authenticate\s*\)/.test(studentRoutes),
    detail: "Tenant routes need trusted tenant middleware.",
  },
  {
    name: "Admission routes currently use legacy authentication",
    passed: /authenticate\s*\)/.test(admissionRoutes),
    detail: "Tenant routes need trusted tenant middleware.",
  },
];

for (const check of checks) {
  console.log(
    `${check.passed ? "FOUND" : "NOT FOUND"}: ${check.name}`
  );
  console.log(`  ${check.detail}`);
}

console.log("\n==============================================");
console.log("AUDIT SUMMARY");
console.log("==============================================");

const found = report.filter(
  (item) => item.status === "FOUND"
).length;

const missing = report.filter(
  (item) => item.status === "MISSING"
).length;

console.log(`Files found: ${found}`);
console.log(`Files missing: ${missing}`);
console.log(`Compatibility checks: ${checks.length}`);
console.log(
  `Global Student model imports: ${
    checks[9].passed ? "REQUIRE MIGRATION" : "NOT DETECTED"
  }`
);
console.log(
  `Global Admission model imports: ${
    checks[10].passed ? "REQUIRE MIGRATION" : "NOT DETECTED"
  }`
);

console.log("\nAUDIT COMPLETE — NO DATABASE CHANGES MADE.");
console.log("==============================================\n");
