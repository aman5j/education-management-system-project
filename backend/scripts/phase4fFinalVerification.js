import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const repo = resolve(root, "..");
const commands = [
  ["Phase 4 helper tests", "node", ["--test", "scripts/phase4IndexHelpers.test.js"]],
  ["Institute ownership model verification", "node", ["scripts/verifyInstituteIdModels.js"]],
  ["Schema/index source audit", "node", ["scripts/phase4fSchemaIndexSourceAudit.js"]],
];
console.log("PHASE 4F LOCAL FINAL VERIFICATION — READ ONLY");
for (const [label, executable, args] of commands) {
  const result = spawnSync(executable, args, { cwd: root, encoding: "utf8", windowsHide: true, timeout: 120000 });
  console.log(`${label}: ${result.status === 0 ? "PASS" : "BLOCKED/FAIL"} (exit=${result.status})`);
  if (result.status !== 0) process.exitCode = 1;
  if (result.stdout) console.log(result.stdout.slice(-5000));
  if (result.stderr) console.log(result.stderr.slice(-2000));
}
for (const [label, pattern] of [["Exam Result", /ExamResult|ExamResults/i], ["Subject Question Bank", /SubjectQuestionBank/i]]) {
  const result = spawnSync("git", ["-c", `safe.directory=${repo.replaceAll("\\", "/")}`, "status", "--short", "--", "backend/src", "frontend/src"], { cwd: repo, encoding: "utf8", windowsHide: true });
  const matched = (result.stdout || "").split(/\r?\n/).filter((line) => pattern.test(line));
  console.log(`${label} working-tree status: ${result.status === 0 ? matched.length ? matched.join(" | ") : "NO MATCHING CHANGES" : "UNVERIFIED"}`);
}
for (const path of ["PHASE_4F_FINAL_COMPLETION_REPORT.md", "PHASE_4F_INDEX_DECISION_AUDIT.md", "PHASE_4F_BACKUP_VERIFICATION.md", "PHASE_4F_TWO_INSTITUTE_REGRESSION_PLAN.md"]) {
  try { await readFile(resolve(repo, path)); console.log(`${path}: PRESENT`); } catch { console.log(`${path}: MISSING`); }
}
console.log("DATABASE CHECKS, BACKUP RESTORE VERIFICATION, INDEX CLEANUP AND TWO-INSTITUTE REGRESSION are not performed by this local verification script.");
