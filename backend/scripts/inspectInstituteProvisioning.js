
import dotenv from "dotenv";
import mongoose from "mongoose";

import connectPlatformDB from "../src/config/platformDb.js";
import getInstituteModel from "../src/models/Institute.js";

import User from "../src/models/User.js";
import WebsiteBannerImage from "../src/models/WebsiteBannerImage.js";
import dns from "dns";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

dotenv.config();

const run = async () => {
  let platformConnection;

  try {
    console.log("\nConnecting to application database...");
    await mongoose.connect(process.env.MONGO_URI);

    console.log("Application DB:", mongoose.connection.name);

    console.log("\nConnecting to platform database...");
    platformConnection = await connectPlatformDB();

    console.log("Platform DB:", platformConnection.name);

    const Institute = getInstituteModel(platformConnection);

    // ------------------------------------------
    // 1. INSTITUTE REGISTRY
    // ------------------------------------------

    console.log("\n--- REGISTERED INSTITUTES ---");

    const institutes = await Institute.find({})
      .select("_id name slug domain status provisioningStatus")
      .lean();

    console.table(
      institutes.map((institute) => ({
        id: String(institute._id),
        name: institute.name,
        slug: institute.slug,
        domain: institute.domain,
        status: institute.status,
        provisioningStatus: institute.provisioningStatus,
        isDevelopmentInstitute:
          String(institute._id) ===
          String(process.env.EMS_DEV_INSTITUTE_ID),
      }))
    );

    // ------------------------------------------
    // 2. USER ACCOUNTS
    // ------------------------------------------

    console.log("\n--- USER ACCOUNT OWNERSHIP ---");

    const users = await User.find({})
      .select("name email role instituteId")
      .lean();

    console.table(
      users.map((user) => ({
        name: user.name,
        email: user.email,
        role: user.role,
        instituteId: user.instituteId
          ? String(user.instituteId)
          : "MISSING",
      }))
    );

    // ------------------------------------------
    // 3. MISSING BANNER OWNERSHIP
    // ------------------------------------------

    console.log("\n--- MISSING BANNER OWNERSHIP ---");

    const missingBanners = await WebsiteBannerImage.find({
      $or: [
        { instituteId: { $exists: false } },
        { instituteId: null },
      ],
    })
      .select("_id version updatedBy createdAt")
      .lean();

    console.table(
      missingBanners.map((banner) => ({
        id: String(banner._id),
        version: banner.version,
        updatedBy: banner.updatedBy
          ? String(banner.updatedBy)
          : "",
        createdAt: banner.createdAt,
      }))
    );

    // ------------------------------------------
    // 4. DEVELOPMENT CONFIGURATION
    // ------------------------------------------

    console.log("\n--- DEVELOPMENT CONFIGURATION ---");

    console.log(
      "EMS_DEV_INSTITUTE_ID:",
      process.env.EMS_DEV_INSTITUTE_ID || "NOT CONFIGURED"
    );

    console.log("\nREAD-ONLY INSPECTION COMPLETED.");
    console.log("No database records were modified.");
  } catch (error) {
    console.error("\nINSPECTION FAILED:");
    console.error(error);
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
