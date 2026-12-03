import dns from "node:dns";
import net from "node:net";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

await import("dotenv/config");
const { default: mongoose } = await import("mongoose");
const { promisify } = await import("node:util");
const resolveSrv = promisify(dns.resolveSrv);
const resolveTxt = promisify(dns.resolveTxt);
const resolve4 = promisify(dns.resolve4);
const host = "cluster0.5wpximp.mongodb.net";

function safeError(error) {
  return String(error?.message || error || "Unknown error")
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[REDACTED_URI]")
    .replace(/(password|passwd|token|secret|key)=([^&\s]+)/gi, "$1=[REDACTED]");
}
function report(label, success, detail = "") {
  console.log(`${label}: ${success ? "SUCCESS" : "FAILED"}${detail ? ` — ${detail}` : ""}`);
}
function tcpProbe(address, port = 27017, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: address, port });
    const finish = (ok, detail) => { socket.destroy(); resolve({ ok, detail }); };
    socket.setTimeout(timeoutMs, () => finish(false, "timeout"));
    socket.once("connect", () => finish(true, "connected"));
    socket.once("error", (error) => finish(false, safeError(error)));
  });
}

console.log(`Node.js: ${process.version}`);
console.log(`Configured DNS servers: ${dns.getServers().join(", ")}`);
let srv = [];
try {
  srv = await resolveSrv(`_mongodb._tcp.${host}`);
  report("DNS_SUCCESS", true, `Atlas SRV returned ${srv.length} host(s)`);
} catch (error) { report("DNS_FAILED", false, safeError(error)); }
try {
  const txt = await resolveTxt(host);
  report("DNS_TXT", true, `Atlas TXT returned ${txt.length} record(s)`);
} catch (error) { report("DNS_TXT", false, safeError(error)); }
const hosts = new Set(srv.map(({ name }) => name.replace(/\.$/, "")));
if (hosts.size) {
  for (const shard of hosts) {
    try {
      const ips = await resolve4(shard);
      console.log(`DNS_SHARD_SUCCESS: ${shard} resolved ${ips.length} IPv4 address(es)`);
      for (const ip of ips) {
        const result = await tcpProbe(ip);
        console.log(`TCP_${result.ok ? "SUCCESS" : "FAILED"}: ${shard}:27017 (${result.detail})`);
      }
    } catch (error) { console.log(`DNS_SHARD_FAILED: ${shard}: ${safeError(error)}`); }
  }
} else report("TCP_FAILED", false, "No Atlas shard hosts resolved; TCP was not attempted");

if (!process.env.MONGO_URI) {
  report("MONGODB_AUTH_FAILED", false, "MONGO_URI is not configured");
  report("DATABASE_SELECTION_FAILED", false, "No authenticated database connection");
} else {
  try {
    await mongoose.connect(process.env.MONGO_URI, { tls: true, serverSelectionTimeoutMS: 12000, connectTimeoutMS: 12000 });
    report("MONGODB_AUTH_SUCCESS", true, "MongoDB server selection and authentication succeeded");
    const databaseName = mongoose.connection.db.databaseName;
    report("DATABASE_SELECTION_SUCCESS", true, `selected database: ${databaseName}`);
  } catch (error) {
    report("MONGODB_AUTH_FAILED", false, safeError(error));
    report("DATABASE_SELECTION_FAILED", false, "No authenticated database selected");
  } finally { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); }
}
