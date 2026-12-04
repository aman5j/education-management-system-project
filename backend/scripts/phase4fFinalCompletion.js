import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendDir = resolve(scriptDir, "..");
const repoDir = resolve(backendDir, "..");
const stages = [
  "PREFLIGHT", "BACKUP", "CAPACITY", "INDEX_AUDIT", "ROLE_AUDIT",
  "TWO_INSTITUTE_READINESS", "REGRESSION", "FINAL_VERIFICATION", "COMPLETION_REPORT",
];
const commands = {
  PREFLIGHT: ["scripts/phase4fPreflight.js"],
  BACKUP: ["scripts/phase4fBackupAudit.js"],
  CAPACITY: ["scripts/phase4fDatabaseCapacityAudit.js"],
  INDEX_AUDIT: ["scripts/phase4fCompleteIndexDecisionAudit.js"],
  ROLE_AUDIT: ["scripts/phase4fRoleReferenceAuditFinal.js"],
  TWO_INSTITUTE_READINESS: ["scripts/phase4fTwoInstituteReadinessAudit.js"],
  FINAL_VERIFICATION: ["scripts/phase4fFinalVerification.js"],
};

function usage() {
  console.log(`EMS Phase 4F final completion orchestrator (read-only by default)

Usage:
  node scripts/phase4fFinalCompletion.js --help
  node scripts/phase4fFinalCompletion.js [--stage STAGE[,STAGE...]]

Stages: ${stages.join(", ")}
The default runs every stage. Database audits are read-only. BACKUP inventories
existing archives only; REGRESSION records BLOCKED because no disposable test
runner is provided. No backup creation, restore, test-data write, or index change
is performed by this orchestrator. Review its timestamped report under
docs/phase4f-reports. Secrets and connection strings are redacted from output.`);
}

function sanitize(value) {
  return String(value || "")
    .replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, "[REDACTED_MONGODB_URI]")
    .replace(/((?:password|passwd|token|secret|api[-_]?key|credential)[=:]\s*)[^&\s,}]*/gi, "$1[REDACTED]")
    .replace(/(Authorization:\s*Bearer\s+)[^\s]+/gi, "$1[REDACTED]");
}

function classify(stage, exitCode, output) {
  if (stage === "REGRESSION") return "BLOCKED";
  if (stage === "COMPLETION_REPORT") return "PASS";
  if (exitCode !== 0) return "FAIL";
  if (/\b(BLOCKED|FAILED|FAIL)\b|DATABASE_SELECTION_FAILED|MONGODB_AUTH_FAILED/i.test(output)) return "BLOCKED";
  if (stage === "BACKUP" && /RESTORE_VERIFICATION: NOT PERFORMED/i.test(output)) return "BLOCKED";
  return "PASS";
}

function runScript(stage) {
  const [script] = commands[stage];
  const start = new Date().toISOString();
  const result = spawnSync(process.execPath, [script], {
    cwd: backendDir, encoding: "utf8", windowsHide: true, timeout: 15 * 60 * 1000,
    env: process.env,
  });
  const output = sanitize(`${result.stdout || ""}${result.stderr ? `\nSTDERR:\n${result.stderr}` : ""}`);
  return {
    stage, startedAt: start, completedAt: new Date().toISOString(),
    command: `node ${script}`, exitCode: result.status ?? (result.error ? 1 : null),
    status: classify(stage, result.status ?? 1, output),
    evidence: output.slice(-30000),
    failureReason: result.error ? sanitize(result.error.message) : result.signal ? `Process stopped by ${result.signal}` : null,
  };
}

function blockedStage(stage, reason) {
  const now = new Date().toISOString();
  return { stage, startedAt: now, completedAt: now, command: null, exitCode: null, status: "BLOCKED", evidence: "", failureReason: reason };
}

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) { usage(); process.exit(0); }
if (args.some((arg) => ["--create-backups", "--restore-test", "--run-regression", "--drop", "--apply"].includes(arg))) {
  console.error("BLOCKED: this read-only orchestrator does not accept backup-creation, restore, regression-write, or index-mutation flags. Follow the separately gated manual procedures in the Phase 4F reports.");
  process.exit(2);
}

let selected = stages;
const stageAt = args.indexOf("--stage");
if (stageAt !== -1) {
  const value = args[stageAt + 1];
  if (!value) { console.error("--stage requires a comma-separated stage list."); process.exit(2); }
  selected = value.split(",").map((name) => name.trim().toUpperCase());
  const unknown = selected.filter((name) => !stages.includes(name));
  if (unknown.length) { console.error(`Unknown stage(s): ${unknown.join(", ")}`); process.exit(2); }
}
if (args.some((arg, index) => arg.startsWith("--") && arg !== "--stage" && args[index - 1] !== "--stage")) {
  console.error("Unknown option. Use --help."); process.exit(2);
}

const results = [];
for (const stage of selected) {
  if (stage === "COMPLETION_REPORT") {
    results.push({
      stage, startedAt: new Date().toISOString(), completedAt: new Date().toISOString(),
      command: null, exitCode: 0, status: "PASS",
      evidence: "Orchestration/report generation only; this status does not mean Phase 4F acceptance criteria passed.",
      failureReason: null,
    });
  } else if (stage === "REGRESSION") {
    results.push(blockedStage(stage, "No isolated two-institute regression runner/environment was verified. Readiness inspection is not a regression pass."));
  } else {
    const result = runScript(stage);
    results.push(result);
    console.log(`\n===== ${stage}: ${result.status} (exit=${result.exitCode}) =====\n${result.evidence}`);
  }
}

const mandatory = stages.filter((stage) => stage !== "COMPLETION_REPORT");
const completeEvidence = mandatory.every((stage) => {
  const result = results.find((entry) => entry.stage === stage);
  return result?.status === "PASS";
});
const report = {
  generatedAt: new Date().toISOString(),
  verdict: completeEvidence ? "PHASE 4F COMPLETE — READY FOR PHASE 5" : "PHASE 4F INCOMPLETE — PHASE 5 NOT AUTHORIZED",
  selectedStages: selected,
  mandatoryStageEvidenceComplete: completeEvidence,
  results,
  notes: [
    "Unselected stages are NOT RUN, not passed.",
    "This orchestrator never creates backups, performs restores, writes test records, or mutates indexes.",
    "BACKUP and REGRESSION criteria require the separate isolated/manual procedures documented for Phase 4F.",
    "Atlas plan/capacity requires manual Atlas Console verification.",
  ],
};
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const reportDir = resolve(repoDir, "docs", "phase4f-reports");
await mkdir(reportDir, { recursive: true });
const reportPath = resolve(reportDir, `phase4f-final-completion-${stamp}.json`);
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
console.log(`\nREPORT: ${reportPath}`);
console.log(`VERDICT: ${report.verdict}`);
if (!completeEvidence) process.exitCode = 1;
