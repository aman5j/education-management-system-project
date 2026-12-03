import dns from "node:dns";
import { stat, access } from "node:fs/promises";
import { constants } from "node:fs";
import { spawnSync } from "node:child_process";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

await import("dotenv/config");
const { default: mongoose } = await import("mongoose");
const { resolve } = await import("node:path");
const archivePath = process.env.PHASE4F_BACKUP_ARCHIVE || "C:\\Users\\hp\\EMS-Backups\\education_management_system-20261203-142813.archive.gz";
const tool = (name) => {
  const result = spawnSync("where.exe", [name], { encoding: "utf8", windowsHide: true });
  return result.status === 0 ? result.stdout.trim().split(/\r?\n/)[0] : null;
};
console.log("PHASE 4F BACKUP AUDIT — READ ONLY");
console.log(`MONGO_URI configured: ${Boolean(process.env.MONGO_URI)}`);
console.log(`PLATFORM_MONGO_URI configured: ${Boolean(process.env.PLATFORM_MONGO_URI)}`);
if (!archivePath) console.log("BACKUP_ARCHIVE: BLOCKED — set PHASE4F_BACKUP_ARCHIVE to the known archive path (path only; do not provide credentials).");
else {
  const absolute = resolve(archivePath);
  try {
    await access(absolute, constants.R_OK);
    const info = await stat(absolute);
    console.log(`BACKUP_ARCHIVE: FOUND | bytes=${info.size} | modified=${info.mtime.toISOString()} | path=${absolute}`);
    const sevenZip = tool("7z.exe") || tool("7z");
    const tar = tool("tar.exe") || tool("tar");
    if (sevenZip) {
      const check = spawnSync(sevenZip, ["t", absolute], { encoding: "utf8", windowsHide: true });
      console.log(`ARCHIVE_READABILITY: ${check.status === 0 ? "PASS" : "FAIL"} (7-Zip test exit ${check.status})`);
    } else if (tar) {
      const list = spawnSync(tar, ["-tf", absolute], { encoding: "utf8", windowsHide: true });
      console.log(`ARCHIVE_READABILITY: ${list.status === 0 ? "PASS" : "FAIL"} (tar listing exit ${list.status})`);
    } else console.log("ARCHIVE_READABILITY: BLOCKED — neither 7-Zip nor tar is available.");
    console.log("ARCHIVE_COVERAGE: NOT ESTABLISHED by compressed-stream readability alone; compare the archive database/namespace inventory with the tenant and platform database names using MongoDB Database Tools in an isolated verification flow.");
  } catch (error) { console.log(`BACKUP_ARCHIVE: BLOCKED — ${error.code || "unreadable"}`); }
}
for (const command of ["mongodump.exe", "mongorestore.exe"]) console.log(`${command}: ${tool(command) ? "AVAILABLE" : "NOT AVAILABLE"}`);
const restoreTool = tool("mongorestore.exe") || tool("mongorestore");
if (restoreTool) {
  const help = spawnSync(restoreTool, ["--help"], { encoding: "utf8", windowsHide: true });
  const supportsDryRun = /--dryRun\b/i.test(`${help.stdout || ""}\n${help.stderr || ""}`);
  console.log(`RESTORE_DRY_RUN_FEASIBILITY: ${supportsDryRun ? "POSSIBLE ONLY WITH AN ISOLATED, NONEXISTING TEST DATABASE" : "NOT ESTABLISHED — tool help does not confirm --dryRun"}`);
} else console.log("RESTORE_DRY_RUN_FEASIBILITY: BLOCKED — mongorestore is unavailable.");
console.log("RESTORE_VERIFICATION: NOT PERFORMED — archive listing/testing is not a restore verification. Never restore over an existing database.");
console.log("PLATFORM_BACKUP: ems_platform is a separate database and needs its own verified backup if it exists or contains platform state.");

async function inspect(uri, label, expectedName) {
  if (!uri) { console.log(`${label}: BLOCKED — URI not configured`); return; }
  const client = new mongoose.Mongoose();
  try {
    await client.connect(uri, { serverSelectionTimeoutMS: 10000 });
    const db = client.connection.db;
    if (expectedName && db.databaseName !== expectedName) {
      console.log(`${label}: BLOCKED — configured database name does not match ${expectedName}`); return;
    }
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();
    console.log(`${label}: FOUND database=${db.databaseName}, collections=${collections.length}`);
    for (const { name } of collections) console.log(`  ${name}: documents=${await db.collection(name).countDocuments()}`);
  } catch (error) { console.log(`${label}: BLOCKED — ${String(error.message).replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[REDACTED_URI]")}`); }
  finally { if (client.connection.readyState !== 0) await client.disconnect(); }
}
await inspect(process.env.MONGO_URI, "TENANT_DATABASE", process.env.PHASE4F_TENANT_DATABASE);
await inspect(process.env.PLATFORM_MONGO_URI, "PLATFORM_DATABASE", "ems_platform");
