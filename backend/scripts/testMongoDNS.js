
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const hostname = "cluster0.5wpximp.mongodb.net";

console.log("Testing MongoDB SRV DNS...");
console.log("DNS servers:", dns.getServers());

dns.resolveSrv(`_mongodb._tcp.${hostname}`, (error, addresses) => {
  if (error) {
    console.error("DNS SRV lookup failed:");
    console.error(error.code, error.message);
    process.exitCode = 1;
    return;
  }

  console.log("DNS SRV lookup successful!");
  console.log(addresses);
});
