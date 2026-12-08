
import "dotenv/config";
import dns from "dns";
import net from "net";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const timeoutMs = 7000;

const testTcp = (host, port) =>
  new Promise((resolve) => {
    const socket = new net.Socket();
    let finished = false;

    const finish = (result) => {
      if (finished) return;
      finished = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);

    socket.once("connect", () => {
      finish({
        host,
        port,
        status: "TCP_SUCCESS",
      });
    });

    socket.once("timeout", () => {
      finish({
        host,
        port,
        status: "TCP_TIMEOUT",
      });
    });

    socket.once("error", (error) => {
      finish({
        host,
        port,
        status: "TCP_FAILED",
        error: error.code || error.message,
      });
    });

    socket.connect(port, host);
  });

const run = async () => {
  try {
    const uri = process.env.MONGO_URI;

    if (!uri) {
      throw new Error("MONGO_URI missing in backend/.env");
    }

    const parsed = new URL(uri);
    const hostname = parsed.hostname;

    console.log("MongoDB network diagnostic");
    console.log("Connection type:", parsed.protocol);
    console.log("SRV hostname:", hostname);

    let hosts = [];

    if (parsed.protocol === "mongodb+srv:") {
      console.log("\nResolving MongoDB SRV records...");

      const records = await dns.promises.resolveSrv(
        `_mongodb._tcp.${hostname}`
      );

      hosts = records.map((record) => ({
        host: record.name.replace(/\.$/, ""),
        port: record.port,
      }));

      console.log("SRV records:", hosts.length);
    } else if (parsed.protocol === "mongodb:") {
      hosts = hostname.split(",").map((host) => ({
        host: host.trim(),
        port: Number(parsed.port || 27017),
      }));
    } else {
      throw new Error("Unsupported MongoDB URI protocol.");
    }

    if (!hosts.length) {
      throw new Error("No MongoDB hosts were discovered.");
    }

    const results = [];

    for (const item of hosts) {
      console.log(`\nChecking ${item.host}:${item.port}`);

      let addresses = [];

      try {
        addresses = await dns.promises.lookup(item.host, {
          all: true,
        });
      } catch (error) {
        results.push({
          host: item.host,
          status: "DNS_FAILED",
          error: error.code || error.message,
        });
        continue;
      }

      for (const address of addresses) {
        const result = await testTcp(
          address.address,
          item.port
        );

        results.push({
          ...result,
          databaseHost: item.host,
          ipVersion: address.family,
        });
      }
    }

    console.log("\n========== FINAL RESULTS ==========");

    for (const result of results) {
      console.log(result);
    }

    const success = results.some(
      (item) => item.status === "TCP_SUCCESS"
    );

    console.log(
      "\nOVERALL:",
      success
        ? "AT_LEAST_ONE_MONGODB_HOST_REACHABLE"
        : "NO_MONGODB_HOST_REACHABLE"
    );
  } catch (error) {
    console.error("\nNETWORK_DIAGNOSTIC_FAILED:", error.message);
    process.exitCode = 1;
  }
};

run();
