
import mongoose from "mongoose";

// Platform models use the same default Mongoose connection
// as the EMS application. Platform authentication remains
// separate from tenant authentication.

let connectionPromise = null;

const connectPlatformDB = async () => {
  // The main application may already have connected.
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  // Wait for an existing connection attempt.
  if (mongoose.connection.readyState === 2) {
    return mongoose.connection.asPromise();
  }

  // Compatibility for standalone scripts that still call
  // connectPlatformDB(). This uses MONGO_URI, not a second URI.
  if (!process.env.MONGO_URI) {
    throw new Error(
      "MONGO_URI is required to connect to the EMS database."
    );
  }

  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 10000,
      })
      .then(() => mongoose.connection)
      .catch((error) => {
        connectionPromise = null;
        throw error;
      });
  }

  return connectionPromise;
};

export const getPlatformConnection = () => {
  if (mongoose.connection.readyState !== 1) {
    throw new Error(
      "EMS MongoDB connection is not ready. Connect to the database before accessing platform models."
    );
  }

  return mongoose.connection;
};

export default connectPlatformDB;
