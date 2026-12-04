
import mongoose from "mongoose";

import User from "../models/User.js";
import getInstituteModel from "../models/Institute.js";
import { getPlatformConnection } from "../config/platformDb.js";

const getInstituteModelInstance = () => {
  return getInstituteModel(getPlatformConnection());
};

// POST /api/platform/institutes/:id/admin
// Platform Super Admin creates an Admin for the selected institute.
export const createInstituteAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid institute ID.",
      });
    }

    const name =
      typeof req.body.name === "string"
        ? req.body.name.trim()
        : "";

    const email =
      typeof req.body.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    const password =
      typeof req.body.password === "string"
        ? req.body.password
        : "";

    const phone =
      typeof req.body.phone === "string"
        ? req.body.phone.trim()
        : "";

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Admin name must contain 2–100 characters.",
      });
    }

    if (
      !email ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid Admin email address.",
      });
    }

    if (password.length < 12 || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Password must contain 12–128 characters.",
      });
    }

    if (phone.length > 25) {
      return res.status(400).json({
        success: false,
        message: "Phone number cannot exceed 25 characters.",
      });
    }

    const Institute = getInstituteModelInstance();

    const institute = await Institute.findById(id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: "Institute not found.",
      });
    }

    if (institute.status === "deactivated") {
      return res.status(409).json({
        success: false,
        code: "INSTITUTE_DEACTIVATED",
        message:
          "An Admin account cannot be created for a deactivated institute.",
      });
    }

    // The User email field is globally unique in the shared users collection.
    const existingUser = await User.findOne({ email })
      .select("_id email role instituteId")
      .lean();

    if (existingUser) {
      return res.status(409).json({
        success: false,
        code: "USER_EMAIL_ALREADY_EXISTS",
        message:
          "This email address is already registered. Use a different email address for this institute Admin.",
      });
    }

    // User model pre-save middleware hashes the password.
    // Never accept instituteId, role, status, or createdBy from the client.
    const admin = await User.create({
      name,
      email,
      password,
      phone,
      role: "admin",
      status: "active",
      instituteId: institute._id,
    });

    return res.status(201).json({
      success: true,
      message:
        "Institute Admin account created successfully. The Admin can log in after the institute is provisioned and activated.",
      data: {
        admin: {
          id: String(admin._id),
          name: admin.name,
          email: admin.email,
          phone: admin.phone || "",
          role: admin.role,
          status: admin.status,
          instituteId: String(admin.instituteId),
        },
        institute: {
          id: String(institute._id),
          name: institute.name,
          status: institute.status,
          provisioningStatus: institute.provisioningStatus,
        },
      },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        code: "USER_EMAIL_ALREADY_EXISTS",
        message:
          "This email address is already registered. Use a different email address.",
      });
    }

    return next(error);
  }
};
