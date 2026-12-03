/**
 * PHASE 4F.5.2 — SCHEMA INDEX SOURCE AUDIT
 *
 * READ ONLY:
 * - Reads JavaScript model source files.
 * - Finds index declarations related to institute-scoped fields.
 * - Prints surrounding source lines for manual review.
 * - Does not import models or connect to MongoDB.
 * - Does not modify any project files.
 *
 * Run:
 *   node scripts/phase4fSchemaIndexSourceAudit.js
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODELS_DIR = path.resolve(__dirname, "../src/models");

const CANDIDATE_FIELDS = [
  "rollNo",
  "email",
  "receipt_no",
  "ticketNumber",
  "instituteId",
  "supportcounter",
  "supportCounter",
  "roles",
  "slides",
  "jobs",
  "items",
  "listItems",
  "columnOneLinks",
  "videos",
  "quickLinks",
  "logos",
  "stories",
  "members",
  "testimonials",
  "key",
  "name",
];

const INDEX_PATTERN =
  /\.index\s*\(|index\s*:\s*true|unique\s*:\s*true|sparse\s*:\s*true/;

async function getJavaScriptFiles(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await getJavaScriptFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      files.push(fullPath);
    }
  }

  return files;
}

function hasCandidateField(lines, start, end) {
  const section = lines.slice(start, end + 1).join("\n");

  return CANDIDATE_FIELDS.some((field) => {
    const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b${escaped}\\b`, "i").test(section);
  });
}

function printBlock(file, lines, start, end) {
  console.log(`\nFILE: ${path.relative(process.cwd(), file)}`);
  console.log(`LINES: ${start + 1}-${end + 1}`);

  for (let index = start; index <= end; index += 1) {
    const lineNumber = String(index + 1).padStart(4, " ");
    console.log(`${lineNumber} | ${lines[index]}`);
  }
}

async function main() {
  console.log("============================================================");
  console.log("PHASE 4F.5.2 — SCHEMA INDEX SOURCE AUDIT");
  console.log("MODE: READ ONLY — SOURCE FILE SCAN ONLY");
  console.log("============================================================");

  const files = await getJavaScriptFiles(MODELS_DIR);

  console.log(`Models directory: ${MODELS_DIR}`);
  console.log(`JavaScript model files found: ${files.length}`);

  let matchedBlocks = 0;

  for (const file of files) {
    const content = await fs.readFile(file, "utf8");
    const lines = content.split(/\r?\n/);
    const printedRanges = [];

    for (let index = 0; index < lines.length; index += 1) {
      if (!INDEX_PATTERN.test(lines[index])) continue;

      const start = Math.max(0, index - 10);
      const end = Math.min(lines.length - 1, index + 10);

      if (!hasCandidateField(lines, start, end)) continue;

      const overlaps = printedRanges.some(
        ([previousStart, previousEnd]) =>
          start <= previousEnd && end >= previousStart
      );

      if (overlaps) continue;

      printBlock(file, lines, start, end);
      printedRanges.push([start, end]);
      matchedBlocks += 1;
    }
  }

  console.log("\n============================================================");
  console.log("SOURCE AUDIT SUMMARY");
  console.log("============================================================");
  console.log(`Model files scanned: ${files.length}`);
  console.log(`Relevant index declaration blocks: ${matchedBlocks}`);

  console.log("\nREVIEW NOTES:");
  console.log("- index:true may cause Mongoose to create an index.");
  console.log("- schema.index() declares a schema-level index.");
  console.log("- unique:true and sparse:true must be read with their field definition.");
  console.log("- Historical database indexes may not appear in current model source.");
  console.log("- No source files or database indexes were changed.");

  console.log("\nSOURCE AUDIT COMPLETED — READ ONLY");
}

main().catch((error) => {
  console.error("\nSOURCE AUDIT FAILED:");
  console.error(error?.stack || error);
  process.exitCode = 1;
});