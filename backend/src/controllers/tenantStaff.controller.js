
import mongoose from "mongoose";
import { sanitizeTenantUser } from "../utils/tenantAuth.js";

const sendError = (res, status, message, errorCode) =>
  res.status(status).json({
    success: false,
    message,
    ...(errorCode ? { errorCode } : {}),
  });

const getModel = (req, name) => {
  if (typeof req.getTenantModel !== "function") {
    throw new Error("TENANT_MODEL_ACCESSOR_UNAVAILABLE");
  }

  return req.getTenantModel(name);
};

const isValidId = (value) =>
  mongoose.isValidObjectId(value);

const normalizeEmail = (value) =>
  typeof value === "string"
    ? value.trim().toLowerCase()
    : "";

const escapeRegex = (value = "") =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const STAFF_STATUSES = ["active", "suspended"];

const STAFF_ROLE_FILTER = {
  role: "staff",
};

const STAFF_ROLE_POPULATE = {
  path: "assignedRole",
  select: "name label permissions isActive roleType isSystem",
};

/*
 * GET /api/tenant/staff
 *
 * Lists Staff accounts from the current institute only.
 */
export const getTenantStaff = async (req, res, next) => {
  try {
    const User = getModel(req, "User");

    const {
      search = "",
      status = "",
      page = "1",
      limit = "10",
    } = req.query;

    const pageNumber = Math.max(
      Number(page) || 1,
      1
    );

    const limitNumber = Math.min(
      Math.max(Number(limit) || 10, 1),
      100
    );

    const filter = {
      ...STAFF_ROLE_FILTER,
    };

    if (status) {
      if (!STAFF_STATUSES.includes(status)) {
        return sendError(
          res,
          400,
          "Invalid Staff status. Use active or suspended.",
          "INVALID_STAFF_STATUS"
        );
      }

      filter.status = status;
    }

    const normalizedSearch = String(search).trim();

    if (normalizedSearch) {
      const regex = new RegExp(
        escapeRegex(normalizedSearch),
        "i"
      );

      filter.$or = [
        { name: regex },
        { email: regex },
        { phone: regex },
      ];
    }

    const [users, total] = await Promise.all([
      User.find(filter)
        .select(
          "-password -refreshTokenHash -passwordResetTokenHash -passwordResetExpires"
        )
        .populate(STAFF_ROLE_POPULATE)
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean(),

      User.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        staff: users.map((user) => ({
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          phone: user.phone || "",
          role: user.role,
          status: user.status,
          assignedRole: user.assignedRole
            ? {
                id: user.assignedRole._id.toString(),
                name: user.assignedRole.name,
                label: user.assignedRole.label,
                isActive: user.assignedRole.isActive,
              }
            : null,
          createdAt: user.createdAt,
          lastLoginAt: user.lastLoginAt,
        })),

        pagination: {
          page: pageNumber,
          limit: limitNumber,
          total,
          totalPages: Math.ceil(total / limitNumber),
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * POST /api/tenant/staff
 *
 * Creates a Staff login inside the current institute.
 */
export const createTenantStaff = async (
  req,
  res,
  next
) => {
  try {
    const User = getModel(req, "User");
    const Role = getModel(req, "Role");

    const {
      name,
      email,
      password,
      phone = "",
      assignedRoleId,
    } = req.body;

    if (
      typeof name !== "string" ||
      name.trim().length < 2 ||
      name.trim().length > 100
    ) {
      return sendError(
        res,
        400,
        "Name must contain 2–100 characters.",
        "INVALID_STAFF_NAME"
      );
    }

    const normalizedEmail = normalizeEmail(email);

    if (
      !normalizedEmail ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      return sendError(
        res,
        400,
        "Enter a valid email address.",
        "INVALID_STAFF_EMAIL"
      );
    }

    if (
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128
    ) {
      return sendError(
        res,
        400,
        "Initial password must contain 12–128 characters.",
        "INVALID_STAFF_PASSWORD"
      );
    }

    if (
      typeof phone !== "string" ||
      phone.length > 30
    ) {
      return sendError(
        res,
        400,
        "Phone number must be text with at most 30 characters.",
        "INVALID_STAFF_PHONE"
      );
    }

    if (!isValidId(assignedRoleId)) {
      return sendError(
        res,
        400,
        "Select a valid Staff role.",
        "INVALID_STAFF_ROLE_ID"
      );
    }

    const role = await Role.findOne({
      _id: assignedRoleId,
      roleType: "staff",
      isSystem: false,
      isActive: true,
    });

    if (!role) {
      return sendError(
        res,
        400,
        "The selected Staff role does not exist or is inactive.",
        "STAFF_ROLE_NOT_AVAILABLE"
      );
    }

    const existingUser = await User.findOne({
      email: normalizedEmail,
    })
      .select("_id")
      .lean();

    if (existingUser) {
      return sendError(
        res,
        409,
        "An account with this email already exists.",
        "DUPLICATE_STAFF_EMAIL"
      );
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      phone: phone.trim(),
      role: "staff",
      assignedRole: role._id,
      status: "active",
      createdBy: req.tenantUser?._id || null,
    });

    const safeUser = await User.findById(user._id)
      .populate(STAFF_ROLE_POPULATE);

    return res.status(201).json({
      success: true,
      message: "Staff account created successfully.",
      data: sanitizeTenantUser(safeUser),
    });
  } catch (error) {
    if (error?.code === 11000) {
      return sendError(
        res,
        409,
        "An account with this email already exists.",
        "DUPLICATE_STAFF_EMAIL"
      );
    }

    return next(error);
  }
};

/*
 * PATCH /api/tenant/staff/:id/status
 *
 * Suspension revokes the refresh token.
 */
export const updateTenantStaffStatus = async (
  req,
  res,
  next
) => {
  try {
    const User = getModel(req, "User");

    const { id } = req.params;
    const { status } = req.body;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid Staff account ID.",
        "INVALID_STAFF_ID"
      );
    }

    if (!STAFF_STATUSES.includes(status)) {
      return sendError(
        res,
        400,
        "Status must be active or suspended.",
        "INVALID_STAFF_STATUS"
      );
    }

    const staff = await User.findOne({
      _id: id,
      role: "staff",
    }).select("+refreshTokenHash");

    if (!staff) {
      return sendError(
        res,
        404,
        "Staff account not found.",
        "STAFF_NOT_FOUND"
      );
    }

    staff.status = status;

    if (status === "suspended") {
      staff.refreshTokenHash = null;
    }

    await staff.save();

    return res.status(200).json({
      success: true,
      message:
        status === "suspended"
          ? "Staff account suspended successfully."
          : "Staff account activated successfully.",
      data: {
        id: staff._id.toString(),
        name: staff.name,
        email: staff.email,
        status: staff.status,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * PATCH /api/tenant/staff/:id/password
 *
 * Admin resets a Staff password.
 * The existing User schema performs bcrypt hashing.
 */
export const resetTenantStaffPassword = async (
  req,
  res,
  next
) => {
  try {
    const User = getModel(req, "User");

    const { id } = req.params;
    const { newPassword } = req.body;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid Staff account ID.",
        "INVALID_STAFF_ID"
      );
    }

    if (
      typeof newPassword !== "string" ||
      newPassword.length < 12 ||
      newPassword.length > 128
    ) {
      return sendError(
        res,
        400,
        "Password must contain 12–128 characters.",
        "INVALID_STAFF_PASSWORD"
      );
    }

    const staff = await User.findOne({
      _id: id,
      role: "staff",
    }).select("+refreshTokenHash");

    if (!staff) {
      return sendError(
        res,
        404,
        "Staff account not found.",
        "STAFF_NOT_FOUND"
      );
    }

    staff.password = newPassword;
    staff.refreshTokenHash = null;

    await staff.save();

    return res.status(200).json({
      success: true,
      message:
        "Staff password reset successfully. The Staff member must sign in again.",
    });
  } catch (error) {
    return next(error);
  }
};
