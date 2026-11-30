
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, "../..");

const files = [
  "src/controllers/admission.controller.js",
  "src/routes/admission.routes.js",
  "src/validators/admission.validator.js",
  "src/models/schemas/StudentAdmission.schema.js",
  "src/models/StudentAdmission.js",
  "src/models/schemas/Student.schema.js",
  "src/models/schemas/Course.schema.js",
  "src/models/schemas/Batch.schema.js",
  "src/controllers/tenantBatch.controller.js",
  "src/routes/tenantBatch.routes.js",
  "src/controllers/tenantStudent.controller.js",
  "src/routes/tenantStudent.routes.js",
  "src/config/tenantCollectionRegistry.js",
  "src/middleware/tenantModelContext.middleware.js",
  "src/middleware/tenantResolver.middleware.js",
  "src/middleware/tenantAuth.middleware.js",
  "src/middleware/tenantAuthorization.middleware.js",
  "src/app.js",
];

const readFile = (relativePath) => {
  const absolutePath = path.join(backendRoot, relativePath);

  if (!fs.existsSync(absolutePath)) return null;

  return fs.readFileSync(absolutePath, "utf8");
};

const extractImports = (source = "") =>
  [
    ...source.matchAll(
      /^\s*import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["'];?/gm
    ),
  ].map((match) => match[1]);

const extractExports = (source = "") =>
  [
    ...source.matchAll(
      /^\s*export\s+(?:const|async function|function|class)\s+([A-Za-z0-9_$]+)/gm
    ),
  ].map((match) => match[1]);

const report = new Map();

console.log("\n==============================================");
console.log("PHASE 4E — BATCH 4D-1");
console.log("TENANT ADMISSION READINESS AUDIT");
console.log("==============================================");

for (const relativePath of files) {
  const source = readFile(relativePath);

  report.set(relativePath, source);

  console.log(
    `${source === null ? "MISSING" : "FOUND"}: ${relativePath}`
  );
}

const source = (file) => report.get(file) || "";

const admissionController = source(
  "src/controllers/admission.controller.js"
);
const admissionRoutes = source(
  "src/routes/admission.routes.js"
);
const admissionValidator = source(
  "src/validators/admission.validator.js"
);
const admissionSchema = source(
  "src/models/schemas/StudentAdmission.schema.js"
);
const studentSchema = source(
  "src/models/schemas/Student.schema.js"
);
const courseSchema = source(
  "src/models/schemas/Course.schema.js"
);
const batchSchema = source(
  "src/models/schemas/Batch.schema.js"
);
const tenantBatchController = source(
  "src/controllers/tenantBatch.controller.js"
);
const registry = source(
  "src/config/tenantCollectionRegistry.js"
);
const app = source("src/app.js");

console.log("\n==============================================");
console.log("LEGACY ADMISSION API INVENTORY");
console.log("==============================================");

console.log("\nAdmission controller imports:");

for (const item of extractImports(admissionController)) {
  console.log(`  - ${item}`);
}

console.log("\nAdmission controller exports:");

for (const item of extractExports(admissionController)) {
  console.log(`  - ${item}`);
}

console.log("\nAdmission route imports:");

for (const item of extractImports(admissionRoutes)) {
  console.log(`  - ${item}`);
}

console.log("\n==============================================");
console.log("ADMISSION SCHEMA FIELDS");
console.log("==============================================");

const schemaFields = [
  "student_id",
  "course_id",
  "batch_id",
  "course_type",
  "course_fee",
  "discount_type",
  "discount_value",
  "is_gst_taken",
  "gst_amount",
  "final_amount",
  "admission_fee",
  "paid_amount",
  "admission_date",
  "referral_source",
  "status",
  "remark",
];

for (const field of schemaFields) {
  console.log(
    `${new RegExp(`\\b${field}\\s*:`).test(admissionSchema) ? "FOUND" : "MISSING"}: ${field}`
  );
}

console.log("\n==============================================");
console.log("BUSINESS RULE INVENTORY");
console.log("==============================================");

const businessRules = [
  {
    name: "Discount supports Amount and Percentage",
    pattern: /["']Amount["']/.test(admissionController) &&
      /["']Percentage["']/.test(admissionController),
  },
  {
    name: "Percentage discount is capped at 100",
    pattern: /normalizedDiscountValue\s*>\s*100/.test(admissionController),
  },
  {
    name: "Discount cannot exceed course fee",
    pattern: /Math\.min\s*\(\s*discountAmount\s*,\s*normalizedCourseFee/.test(admissionController),
  },
  {
    name: "GST is conditional",
    pattern: /isGstTaken\s*\?/.test(admissionController),
  },
  {
    name: "Admission fee is included in final amount",
    pattern: /taxableAmount\s*\+\s*normalizedGstAmount\s*\+\s*normalizedAdmissionFee/.test(admissionController),
  },
  {
    name: "Final amount rounds down to whole rupees",
    pattern: /Math\.floor\s*\(/.test(admissionController),
  },
  {
    name: "Paid amount cannot exceed final amount",
    pattern: /normalizedPaidAmount\s*>\s*calculations\.finalAmount/.test(admissionController),
  },
  {
    name: "Batch must belong to selected Course",
    pattern: /batch\.course_id\)\s*!==\s*String\(course\._id\)/.test(admissionController),
  },
  {
    name: "Admission status supports Active, Completed and Dropped",
    pattern: ["Active", "Completed", "Dropped"].every(
      (status) => admissionSchema.includes(`"${status}"`)
    ),
  },
  {
    name: "Remaining amount virtual exists",
    pattern: /remaining_amount/.test(admissionSchema),
  },
  {
    name: "Admission update recalculates amounts",
    pattern: /export const updateAdmission/.test(admissionController) &&
      /calculateAdmissionAmounts/.test(admissionController),
  },
  {
    name: "Admission deletion exists",
    pattern: /export const deleteAdmission/.test(admissionController),
  },
];

for (const rule of businessRules) {
  console.log(
    `${rule.pattern ? "FOUND" : "REVIEW"}: ${rule.name}`
  );
}

console.log("\n==============================================");
console.log("TENANT MIGRATION READINESS");
console.log("==============================================");

const checks = [
  {
    name: "StudentAdmission is registered as a tenant model",
    passed: /\bStudentAdmission\s*:\s*["']studentadmissions["']/.test(registry),
  },
  {
    name: "Tenant Batch controller resolves StudentAdmission",
    passed: /getTenantModel\s*\(\s*["']StudentAdmission["']\s*\)/.test(tenantBatchController),
  },
  {
    name: "Legacy Admission controller imports global StudentAdmission",
    passed: /import\s+StudentAdmission\s+from\s+["']\.\.\/models\/StudentAdmission\.js["']/.test(admissionController),
  },
  {
    name: "Legacy Admission controller imports global Student",
    passed: /import\s+Student\s+from\s+["']\.\.\/models\/Student\.js["']/.test(admissionController),
  },
  {
    name: "Legacy Admission controller imports global Course",
    passed: /import\s+Course\s+from\s+["']\.\.\/models\/Course\.js["']/.test(admissionController),
  },
  {
    name: "Legacy Admission controller imports global Batch",
    passed: /import\s+Batch\s+from\s+["']\.\.\/models\/Batch\.js["']/.test(admissionController),
  },
  {
    name: "Legacy Admission routes use legacy authentication",
    passed: /router\.use\s*\(\s*authenticate\s*\)/.test(admissionRoutes),
  },
  {
    name: "Legacy Admission routes use legacy permissions",
    passed: /requirePermission\s*\(\s*["']admissions\./.test(admissionRoutes),
  },
  {
    name: "Tenant Admission router is not yet mounted",
    passed: !/tenantAdmissionRoutes/.test(app) &&
      !/\/api\/tenant\/admissions/.test(app),
  },
  {
    name: "Student schema has no direct batch_id field",
    passed: !/\bbatch_id\s*:/.test(studentSchema),
  },
  {
    name: "Admission schema retains Student, Course and Batch references",
    passed: ["student_id", "course_id", "batch_id"].every(
      (field) => new RegExp(`\\b${field}\\s*:`).test(admissionSchema)
    ),
  },
];

for (const check of checks) {
  console.log(
    `${check.passed ? "PASS" : "REVIEW"}: ${check.name}`
  );
}

console.log("\n==============================================");
console.log("VALIDATOR INVENTORY");
console.log("==============================================");

console.log(
  "Create validator exports:",
  extractExports(admissionValidator).filter(
    (name) => name.toLowerCase().includes("create")
  )
);

console.log(
  "Update validator exports:",
  extractExports(admissionValidator).filter(
    (name) => name.toLowerCase().includes("update")
  )
);

console.log("\n==============================================");
console.log("MIGRATION SAFETY");
console.log("==============================================");

console.log(
  "Student schema rollNo:",
  /\brollNo\s*:/.test(studentSchema) ? "FOUND" : "MISSING"
);

console.log(
  "Student schema profileImage:",
  /\bprofileImage\s*:/.test(studentSchema) ? "FOUND" : "MISSING"
);

console.log(
  "Student schema signature:",
  /\bsignature\s*:/.test(studentSchema) ? "FOUND" : "MISSING"
);

console.log(
  "Course schema loaded:",
  courseSchema.length > 0 ? "YES" : "NO"
);

console.log(
  "Batch schema loaded:",
  batchSchema.length > 0 ? "YES" : "NO"
);

console.log(
  "Tenant Batch uses admission-based seat counts:",
  /StudentAdmission\.aggregate/.test(tenantBatchController)
    ? "YES"
    : "REVIEW"
);

console.log("\n==============================================");
console.log("AUDIT SUMMARY");
console.log("==============================================");

const foundFiles = [...report.values()].filter(
  (item) => item !== null
).length;

const missingFiles = files.length - foundFiles;

console.log(`Files checked: ${files.length}`);
console.log(`Files found: ${foundFiles}`);
console.log(`Files missing: ${missingFiles}`);
console.log(`Business rules inventoried: ${businessRules.length}`);
console.log(`Tenant migration checks: ${checks.length}`);

console.log("\nAUDIT ONLY — NO DATABASE OR PRODUCTION FILES CHANGED.");
console.log("==============================================\n");
