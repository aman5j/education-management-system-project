
import crypto from "crypto";
import jwt from "jsonwebtoken";

export const ROLES = Object.freeze({
  ADMIN: "admin",
  STAFF: "staff",
  STUDENT: "student",
  WEBSITE_EDITOR: "website_editor",
});

export const ACCOUNT_STATUS = Object.freeze({
  ACTIVE: "active",
  SUSPENDED: "suspended",
});

const getInstituteId = (user) => {
  const instituteId = user?.instituteId;

  if (!instituteId) {
    throw new Error("User account is not assigned to an institute.");
  }

  return instituteId.toString();
};

// Access token always expires independently after 24 hours.
export const createAccessToken = (
  user,
  expiresIn = process.env.JWT_ACCESS_EXPIRES_IN || "24h"
) => {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      instituteId: getInstituteId(user),
      type: "access",
    },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn }
  );
};

// Refresh token keeps its own independent expiration.
export const createRefreshToken = (
  user,
  expiresIn = process.env.JWT_REFRESH_EXPIRES_IN || "7d"
) => {
  return jwt.sign(
    {
      sub: user._id.toString(),
      instituteId: getInstituteId(user),
      type: "refresh",
    },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn }
  );
};

export const hashToken = (token) => {
  return crypto.createHash("sha256").update(token).digest("hex");
};

export const generateRandomToken = () => {
  return crypto.randomBytes(32).toString("hex");
};

const sanitizeAssignedRole = (assignedRole) => {
  if (!assignedRole) {
    return null;
  }

  if (typeof assignedRole === "object" && assignedRole._id) {
    return {
      id: assignedRole._id.toString(),
      name: assignedRole.name,
      label: assignedRole.label,
      permissions: Array.isArray(assignedRole.permissions)
        ? assignedRole.permissions
        : [],
      isActive: assignedRole.isActive === true,
    };
  }

  return {
    id: assignedRole.toString(),
  };
};

export const sanitizeUser = (user) => {
  return {
    id: user._id.toString(),
    instituteId: user.instituteId
      ? user.instituteId.toString()
      : null,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    assignedRole: sanitizeAssignedRole(user.assignedRole),
    studentRecord: user.studentRecord
      ? user.studentRecord._id
        ? user.studentRecord._id.toString()
        : user.studentRecord.toString()
      : null,
    avatar: user.avatar || null,
    phone: user.phone || "",
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
};
