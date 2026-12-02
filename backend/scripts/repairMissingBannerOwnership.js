
import dotenv from "dotenv";
import mongoose from "mongoose";

import connectPlatformDB from "../src/config/platformDb.js";
import getInstituteModel from "../src/models/Institute.js";

import User from "../src/models/User.js";
import WebsiteBannerImage from "../src/models/WebsiteBannerImage.js";
import dns from "dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

dotenv.config();

const TARGET_BANNER_ID = "6b0fa685a0b1d90daabcb800";

const run = async () => {
  let platformConnection;

  try {
    const instituteId = process.env.EMS_DEV_INSTITUTE_ID;

    if (!mongoose.isValidObjectId(instituteId)) {
      throw new Error("EMS_DEV_INSTITUTE_ID is missing or invalid.");
    }

    await mongoose.connect(process.env.MONGO_URI);
    console.log("Application DB:", mongoose.connection.name);

    platformConnection = await connectPlatformDB();
    console.log("Platform DB:", platformConnection.name);

    const Institute = getInstituteModel(platformConnection);

    const institute = await Institute.findById(instituteId)
      .select("_id name status provisioningStatus")
      .lean();

    if (!institute) {
      throw new Error("Development institute was not found.");
    }

    console.log("\nTarget institute:");
    console.table([{
      id: String(institute._id),
      name: institute.name,
      status: institute.status,
      provisioningStatus: institute.provisioningStatus,
    }]);

    const banner = await WebsiteBannerImage.findById(
      TARGET_BANNER_ID
    )
      .select("_id version instituteId updatedBy")
      .lean();

    if (!banner) {
      throw new Error("Expected banner image was not found.");
    }

    if (banner.instituteId) {
      throw new Error(
        "Banner already has an instituteId. No update required."
      );
    }

    if (!banner.updatedBy) {
      throw new Error(
        "Banner has no updatedBy user. Ownership cannot be verified."
      );
    }

    const owner = await User.findById(banner.updatedBy)
      .select("_id name role instituteId")
      .lean();

    if (!owner) {
      throw new Error(
        "Banner updatedBy user does not exist. Ownership cannot be verified."
      );
    }

    if (String(owner.instituteId) !== String(institute._id)) {
      throw new Error(
        "Banner owner belongs to a different institute. Repair stopped."
      );
    }

    console.log("\nVerified banner owner:");
    console.table([{
      userId: String(owner._id),
      name: owner.name,
      role: owner.role,
      instituteId: String(owner.instituteId),
    }]);

    console.log("\nBanner to repair:");
    console.table([{
      bannerId: String(banner._id),
      version: banner.version,
      currentInstituteId: banner.instituteId || "MISSING",
      targetInstituteId: String(institute._id),
    }]);

    if (!process.argv.includes("--apply")) {
      console.log("\nDRY RUN COMPLETED.");
      console.log("No records were modified.");
      console.log("Run with --apply to perform this verified repair.");
      return;
    }

    const result = await WebsiteBannerImage.updateOne(
      {
        _id: banner._id,
        $or: [
          { instituteId: { $exists: false } },
          { instituteId: null },
        ],
        updatedBy: owner._id,
      },
      {
        $set: {
          instituteId: institute._id,
        },
      }
    );

    if (result.modifiedCount !== 1) {
      throw new Error(
        "Expected exactly one banner update. Check the record before retrying."
      );
    }

    console.log("\nSUCCESS: One banner ownership value was repaired.");
    console.log("No other records were modified.");
  } catch (error) {
    console.error("\nREPAIR FAILED:");
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    if (platformConnection) {
      await platformConnection.close();
    }

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

run();
