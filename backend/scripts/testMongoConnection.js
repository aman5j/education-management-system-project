
import dns from "node:dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);
await import("dotenv/config");
const { default: mongoose } = await import("mongoose");

const connect = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from .env");
    }

    console.log("Connecting to MongoDB...");

    await mongoose.connect(process.env.MONGO_URI, {
      serverSelectionTimeoutMS: 15000,
    });

    console.log("MongoDB connected successfully!");
    console.log("Database:", mongoose.connection.name);

  } catch (error) {
    console.error("MongoDB connection failed:");
    console.error({
      name: error?.name || "Error",
      code: error?.code || null,
      codeName: error?.codeName || null,
    });
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
};

connect();
