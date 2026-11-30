
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const read = (relativePath) =>
  fs.readFileSync(
    path.join(process.cwd(), relativePath),
    "utf8"
  );

const attendanceSchema = read(
  "src/models/schemas/Attendance.schema.js"
);

const attendanceModel = read(
  "src/models/Attendance.js"
);

const attendanceController = read(
  "src/controllers/attendance.controller.js"
);

const attendanceRoutes = read(
  "src/routes/attendance.routes.js"
);

const attendanceReportController = read(
  "src/controllers/attendanceReport.controller.js"
);

const attendanceReportRoutes = read(
  "src/routes/attendanceReport.routes.js"
);

const tenantRegistry = read(
  "src/config/tenantCollectionRegistry.js"
);

const permissions = read(
  "src/constants/permissions.js"
);

const tenantStudentController = read(
  "src/controllers/tenantStudent.controller.js"
);

const tenantStudentRoutes = read(
  "src/routes/tenantStudent.routes.js"
);

const tenantBatchController = read(
  "src/controllers/tenantBatch.controller.js"
);

const app = read("src/app.js");

test("Attendance schema contains required tenant relationships", () => {
  for (const field of [
    "student_id",
    "course_id",
    "batch_id",
    "attendance_date",
    "status",
    "remarks",
    "marked_by",
  ]) {
    assert.match(
      attendanceSchema,
      new RegExp(`${field}:\\s*\\{`),
      `Missing Attendance field: ${field}`
    );
  }
});

test("Attendance schema preserves all existing statuses", () => {
  assert.match(
    attendanceSchema,
    /enum:\s*\[\s*"Present"\s*,\s*"Absent"\s*,\s*"Leave"\s*,\s*"Late"\s*\]/
  );
});

test("Attendance schema preserves unique student-date index", () => {
  assert.match(
    attendanceSchema,
    /student_id:\s*1[\s\S]*?attendance_date:\s*1[\s\S]*?unique:\s*true/
  );
});

test("Attendance model uses the existing shared schema", () => {
  assert.match(
    attendanceModel,
    /from\s+["']\.\/schemas\/Attendance\.schema\.js["']/
  );

  assert.match(
    attendanceModel,
    /mongoose\.model\(["']Attendance["']/
  );
});

test("Attendance is registered as a tenant model", () => {
  assert.match(
    tenantRegistry,
    /Attendance:\s*["']attendances["']/
  );
});

test("Attendance permissions already exist in the registry", () => {
  assert.match(
    permissions,
    /ATTENDANCE_VIEW:\s*["']attendance\.view["']/
  );

  assert.match(
    permissions,
    /ATTENDANCE_MANAGE:\s*["']attendance\.manage["']/
  );
});

test("Legacy Attendance controller dependencies are identified", () => {
  for (const model of [
    "Attendance",
    "Student",
    "Course",
    "Batch",
    "StudentAdmission",
  ]) {
    assert.match(
      attendanceController,
      new RegExp(
        `import\\s+${model}\\s+from\\s+["'][^"']*models/${model}\\.js["']`
      ),
      `Expected legacy model dependency: ${model}`
    );
  }
});

test("Legacy Attendance routes preserve existing permissions", () => {
  assert.match(
    attendanceRoutes,
    /router\.use\(authenticate\)/
  );

  assert.match(
    attendanceRoutes,
    /requirePermission\(["']attendance\.view["']\)/
  );

  assert.match(
    attendanceRoutes,
    /requirePermission\(["']attendance\.manage["']\)/
  );

  assert.match(
    attendanceRoutes,
    /getAttendance/
  );

  assert.match(
    attendanceRoutes,
    /createAttendance/
  );

  assert.match(
    attendanceRoutes,
    /updateAttendance/
  );
});

test("Legacy Attendance report dependencies are identified", () => {
  assert.match(
    attendanceReportController,
    /import\s+Attendance\s+from\s+["'][^"']*models\/Attendance\.js["']/
  );

  assert.match(
    attendanceReportController,
    /import\s+Student\s+from\s+["'][^"']*models\/Student\.js["']/
  );

  assert.match(
    attendanceReportRoutes,
    /requirePermission\(["']attendance\.view["']\)/
  );
});

test("Tenant Student attendance roster already uses tenant models", () => {
  assert.match(
    tenantStudentController,
    /export\s+const\s+getTenantAttendanceRoster/
  );

  assert.match(
    tenantStudentController,
    /getModel\(req,\s*["']Student["']\)/
  );

  assert.match(
    tenantStudentController,
    /getModel\(req,\s*["']StudentAdmission["']\)/
  );

  assert.match(
    tenantStudentController,
    /getModel\(req,\s*["']Batch["']\)/
  );

  assert.match(
    tenantStudentRoutes,
    /requirePermissionMiddleware\(["']attendance\.view["']\)[\s\S]*?getTenantAttendanceRoster/
  );
});

test("Tenant Batch controller derives occupancy from admissions", () => {
  assert.match(
    tenantBatchController,
    /getModel\(req,\s*["']StudentAdmission["']\)/
  );

  assert.match(
    tenantBatchController,
    /getAssignedStudentCount/
  );
});

test("Application preserves existing Attendance API mounts", () => {
  assert.match(
    app,
    /app\.use\(\s*["']\/api\/attendance["']\s*,\s*attendanceRoutes\s*\)/
  );

  assert.match(
    app,
    /attendanceReportRoutes/
  );

  assert.match(
    app,
    /app\.use\(\s*["']\/api\/tenant\/students["']\s*,\s*tenantStudentRoutes\s*\)/
  );
});

test("No Tenant Attendance router is mounted yet", () => {
  assert.doesNotMatch(
    app,
    /app\.use\(\s*["']\/api\/tenant\/attendance["']/
  );
});

console.log(
  "\nRead-only Tenant Attendance readiness audit."
);

console.log(
  "No MongoDB connection or database writes are performed."
);
