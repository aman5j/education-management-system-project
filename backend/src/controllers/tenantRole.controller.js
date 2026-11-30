
import mongoose from "mongoose";
import { ALL_PERMISSION_KEYS, hasPermission } from "../constants/permissions.js";

const allowedPermissions = new Set(ALL_PERMISSION_KEYS);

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

const isValidId = (value) => mongoose.isValidObjectId(value);

const normalizePermissions = (permissions) => {
  if (!Array.isArray(permissions)) {
    return {
      valid: false,
      message: "Permissions must be an array.",
    };
  }

  if (permissions.some((permission) => typeof permission !== "string")) {
    return {
      valid: false,
      message: "One or more permissions are invalid.",
    };
  }

  const normalized = [...new Set(permissions)];

  const invalidPermissions = normalized.filter(
    (permission) => !allowedPermissions.has(permission)
  );

  if (invalidPermissions.length) {
    return {
      valid: false,
      message: "One or more permissions are invalid.",
    };
  }

  return {
    valid: true,
    permissions: normalized,
  };
};

const serializeRole = (role) => ({
  id: role._id.toString(),
  name: role.name,
  label: role.label,
  description: role.description || "",
  permissions: role.permissions || [],
  isActive: role.isActive,
  isSystem: role.isSystem,
  createdAt: role.createdAt,
  updatedAt: role.updatedAt,
});

const isCustomStaffRole = (role) =>
  Boolean(
    role &&
    role.roleType === "staff" &&
    role.isSystem !== true
  );

const canManagePermissions = (req) => {
  if (req.tenantUser?.role === "admin") {
    return true;
  }

  const assignedRole = req.tenantUser?.assignedRole;

  return Boolean(
    assignedRole &&
    assignedRole.isActive === true &&
    Array.isArray(assignedRole.permissions) &&
    hasPermission(
      assignedRole.permissions,
      "roles.manage_permissions"
    )
  );
};

/*
 * GET /api/tenant/roles
 *
 * Lists custom Staff roles from the current tenant.
 */
export const getTenantRoles = async (req, res, next) => {
  try {
    const Role = getModel(req, "Role");

    const roles = await Role.find({
      roleType: "staff",
      isSystem: false,
    })
      .sort({ label: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: roles.map(serializeRole),
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * GET /api/tenant/roles/permissions
 *
 * Returns the existing permission registry.
 */
export const getTenantAvailablePermissions = async (
  req,
  res,
  next
) => {
  try {
    return res.status(200).json({
      success: true,
      data: ALL_PERMISSION_KEYS,
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * POST /api/tenant/roles
 *
 * Creates a custom Staff role inside the current tenant.
 */
export const createTenantRole = async (req, res, next) => {
  try {
    const Role = getModel(req, "Role");

    const {
      name,
      label,
      description,
      permissions,
    } = req.body;

    if (
      typeof name !== "string" ||
      typeof label !== "string" ||
      !name.trim() ||
      !label.trim()
    ) {
      return sendError(
        res,
        400,
        "Role name and label are required.",
        "INVALID_ROLE_DETAILS"
      );
    }

    const normalizedName = name.trim().toLowerCase();
    const normalizedLabel = label.trim();

    if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(normalizedName)) {
      return sendError(
        res,
        400,
        "Role name may contain lowercase letters, numbers, hyphens, and underscores.",
        "INVALID_ROLE_NAME"
      );
    }

    if (normalizedLabel.length > 80) {
      return sendError(
        res,
        400,
        "Role label cannot exceed 80 characters.",
        "INVALID_ROLE_LABEL"
      );
    }

    if (
      description !== undefined &&
      (typeof description !== "string" || description.length > 300)
    ) {
      return sendError(
        res,
        400,
        "Description must be text with at most 300 characters.",
        "INVALID_ROLE_DESCRIPTION"
      );
    }

    const permissionResult = normalizePermissions(
      permissions === undefined ? [] : permissions
    );

    if (!permissionResult.valid) {
      return sendError(
        res,
        400,
        permissionResult.message,
        "INVALID_ROLE_PERMISSIONS"
      );
    }

    const existingRole = await Role.findOne({
      name: normalizedName,
    }).select("_id");

    if (existingRole) {
      return sendError(
        res,
        409,
        "A role with this name already exists.",
        "DUPLICATE_ROLE_NAME"
      );
    }

    const role = await Role.create({
      name: normalizedName,
      label: normalizedLabel,
      description: description?.trim() || "",
      permissions: permissionResult.permissions,
      roleType: "staff",
      isSystem: false,
      isActive: true,
    });

    return res.status(201).json({
      success: true,
      message: "Staff role created successfully.",
      data: serializeRole(role),
    });
  } catch (error) {
    if (error?.code === 11000) {
      return sendError(
        res,
        409,
        "A role with this name already exists.",
        "DUPLICATE_ROLE_NAME"
      );
    }

    return next(error);
  }
};

/*
 * PUT /api/tenant/roles/:id
 *
 * Updates a custom Staff role.
 *
 * Updating permissions additionally requires roles.manage_permissions.
 * Admin accounts have full tenant-level access.
 */
export const updateTenantRole = async (req, res, next) => {
  try {
    const Role = getModel(req, "Role");
    const User = getModel(req, "User");

    const { id } = req.params;
    const {
      label,
      description,
      permissions,
      isActive,
    } = req.body;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid role ID.",
        "INVALID_ROLE_ID"
      );
    }

    if (
      permissions !== undefined &&
      !canManagePermissions(req)
    ) {
      return sendError(
        res,
        403,
        "You do not have permission to manage role permissions.",
        "ROLE_PERMISSION_MANAGEMENT_FORBIDDEN"
      );
    }

    const role = await Role.findById(id);

    if (!isCustomStaffRole(role)) {
      return sendError(
        res,
        404,
        "Staff role not found.",
        "ROLE_NOT_FOUND"
      );
    }

    if (label !== undefined) {
      if (
        typeof label !== "string" ||
        !label.trim() ||
        label.trim().length > 80
      ) {
        return sendError(
          res,
          400,
          "Role label must contain 1–80 characters.",
          "INVALID_ROLE_LABEL"
        );
      }

      role.label = label.trim();
    }

    if (description !== undefined) {
      if (
        typeof description !== "string" ||
        description.length > 300
      ) {
        return sendError(
          res,
          400,
          "Description cannot exceed 300 characters.",
          "INVALID_ROLE_DESCRIPTION"
        );
      }

      role.description = description.trim();
    }

    if (permissions !== undefined) {
      const permissionResult = normalizePermissions(permissions);

      if (!permissionResult.valid) {
        return sendError(
          res,
          400,
          permissionResult.message,
          "INVALID_ROLE_PERMISSIONS"
        );
      }

      role.permissions = permissionResult.permissions;
    }

    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return sendError(
          res,
          400,
          "isActive must be a boolean.",
          "INVALID_ROLE_STATUS"
        );
      }

      if (isActive === false) {
        const assignedUsers = await User.exists({
          assignedRole: role._id,
          role: "staff",
        });

        if (assignedUsers) {
          return sendError(
            res,
            409,
            "This role is assigned to staff. Reassign those accounts before deactivating it.",
            "ROLE_HAS_ASSIGNED_STAFF"
          );
        }
      }

      role.isActive = isActive;
    }

    await role.save();

    return res.status(200).json({
      success: true,
      message: "Staff role updated successfully.",
      data: serializeRole(role),
    });
  } catch (error) {
    return next(error);
  }
};

/*
 * DELETE /api/tenant/roles/:id
 *
 * Deletes a custom Staff role only when no Staff account uses it.
 */
export const deleteTenantRole = async (req, res, next) => {
  try {
    const Role = getModel(req, "Role");
    const User = getModel(req, "User");

    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(
        res,
        400,
        "Invalid role ID.",
        "INVALID_ROLE_ID"
      );
    }

    const role = await Role.findById(id);

    if (!isCustomStaffRole(role)) {
      return sendError(
        res,
        404,
        "Staff role not found.",
        "ROLE_NOT_FOUND"
      );
    }

    const assignedUsers = await User.exists({
      assignedRole: role._id,
      role: "staff",
    });

    if (assignedUsers) {
      return sendError(
        res,
        409,
        "This role is assigned to staff. Reassign those accounts before deleting it.",
        "ROLE_HAS_ASSIGNED_STAFF"
      );
    }

    await Role.deleteOne({
      _id: role._id,
    });

    return res.status(200).json({
      success: true,
      message: "Staff role deleted successfully.",
    });
  } catch (error) {
    return next(error);
  }
};
