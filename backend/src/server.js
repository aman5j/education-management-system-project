
import dotenv from "dotenv";
import dns from "dns";

dotenv.config();

dns.setServers(["1.1.1.1", "8.8.8.8"]);

import app from "./app.js";
import connectDB, { closeDB } from "./config/db.js";

const PORT = process.env.PORT || 5000;
const SHUTDOWN_TIMEOUT_MS = (() => {
  const parsed = Number.parseInt(process.env.SHUTDOWN_TIMEOUT_MS, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 10000;
})();

let server = null;
let isShuttingDown = false;

export const createShutdownHandler = ({
  httpServer,
  closeDatabase = closeDB,
  timeoutMs = SHUTDOWN_TIMEOUT_MS,
  exit = (code) => process.exit(code),
}) => {
  let shuttingDown = false;

  return async (signal) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;

    console.log(`\nReceived ${signal}. Starting graceful shutdown...`);

    const forceTimer = setTimeout(() => {
      console.error(`Graceful shutdown timed out after ${timeoutMs}ms.`);
      exit(1);
    }, timeoutMs);

    if (typeof forceTimer.unref === "function") {
      forceTimer.unref();
    }

    let exitCode = 0;

    try {
      if (httpServer && httpServer.listening) {
        await new Promise((resolve, reject) => {
          httpServer.close((error) => {
            if (error) reject(error);
            else resolve();
          });
        });
        console.log("HTTP server closed.");
      }
    } catch (error) {
      exitCode = 1;
      console.error("Error closing HTTP server:", error?.message || error);
    }

    try {
      await closeDatabase();
    } catch (error) {
      exitCode = 1;
      console.error("Error closing MongoDB connection:", error?.message || error);
    }

    clearTimeout(forceTimer);
    exit(exitCode);
  };
};

const startServer = async () => {
  try {
    // One shared MongoDB connection for EMS and Platform models.
    await connectDB();

    server = app.listen(PORT, () => {
      console.log("");
      console.log("======================================");
      console.log(" Education Management System");
      console.log(" Backend Server");
      console.log("======================================");
      console.log(`Server: http://localhost:${PORT}`);
      console.log(`Health: http://localhost:${PORT}/api/health`);
      console.log("======================================");
      console.log("");
    });

    server.on("error", (error) => {
      console.error("HTTP server error:", error?.message || error);
      if (!isShuttingDown) {
        process.exit(1);
      }
    });

    const handleShutdown = createShutdownHandler({
      httpServer: server,
      closeDatabase: closeDB,
      timeoutMs: SHUTDOWN_TIMEOUT_MS,
    });

    process.on("SIGTERM", () => {
      isShuttingDown = true;
      handleShutdown("SIGTERM");
    });

    process.on("SIGINT", () => {
      isShuttingDown = true;
      handleShutdown("SIGINT");
    });
  } catch (error) {
    console.error("Server startup failed:");
    console.error(error.message);

    process.exit(1);
  }
};

startServer();
