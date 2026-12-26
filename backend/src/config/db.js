import mongoose from "mongoose";

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

let listenersAttached = false;

const attachConnectionListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on("error", (error) => {
    console.error("MongoDB connection error:", error?.message || "Unknown error");
  });

  mongoose.connection.on("disconnected", () => {
    console.warn("MongoDB disconnected.");
  });

  mongoose.connection.on("reconnected", () => {
    console.log("MongoDB reconnected.");
  });
};

export const getMongoConnectionOptions = () => {
  const maxPoolSize = parsePositiveInt(process.env.MONGO_MAX_POOL_SIZE, 10);
  const rawMinPoolSize = parsePositiveInt(process.env.MONGO_MIN_POOL_SIZE, 2);

  return {
    maxPoolSize,
    minPoolSize: Math.min(rawMinPoolSize, maxPoolSize),
    serverSelectionTimeoutMS: parsePositiveInt(
      process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS,
      10000
    ),
    connectTimeoutMS: parsePositiveInt(
      process.env.MONGO_CONNECT_TIMEOUT_MS,
      10000
    ),
    socketTimeoutMS: parsePositiveInt(
      process.env.MONGO_SOCKET_TIMEOUT_MS,
      45000
    ),
    maxIdleTimeMS: parsePositiveInt(process.env.MONGO_MAX_IDLE_TIME_MS, 60000),
  };
};

const connectDB = async () => {
  attachConnectionListeners();

  // Reuse the shared EMS/Platform connection if already open or connecting.
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (mongoose.connection.readyState === 2) {
    return mongoose.connection.asPromise();
  }

  try {
    const connection = await mongoose.connect(
      process.env.MONGO_URI,
      getMongoConnectionOptions()
    );

    console.log(`MongoDB connected: ${connection.connection.host}`);
    return connection.connection;
  } catch (error) {
    console.error("MongoDB connection failed:");
    console.error(error.message);

    process.exit(1);
  }
};

export const closeDB = async () => {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.connection.close();
  console.log("MongoDB connection closed.");
};

export default connectDB;