
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Role from "../models/Role.js";

const AUTH_USER_PROJECTION =
  "_id instituteId name email role assignedRole studentRecord status phone avatar lastLoginAt createdAt updatedAt";

const AUTH_ROLE_PROJECTION =
  "_id name label permissions isActive roleType isSystem";

export const authenticate = async (req, res, next) => {
  const authorization = req.headers.authorization;

  if (!authorization || !authorization.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
  }

  const token = authorization.split(" ")[1];

  let decoded;

  try {
    decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Access token expired.",
        code: "ACCESS_TOKEN_EXPIRED",
      });
    }

    return res.status(401).json({
      success: false,
      message: "Invalid authentication token.",
    });
  }

  if (decoded.type !== "access") {
    return res.status(401).json({
      success: false,
      message: "Invalid access token.",
    });
  }

  try {
    const instituteId = req.institute?.instituteId;

    if (
      !instituteId ||
      !decoded.instituteId ||
      String(decoded.instituteId) !== String(instituteId)
    ) {
      return res.status(401).json({
        success: false,
        code: "INSTITUTE_SESSION_MISMATCH",
        message:
          "Your session does not belong to this institute. Please sign in again.",
      });
    }

    if (
      req.institute.status !== "active" ||
      req.institute.provisioningStatus !== "ready"
    ) {
      return res.status(403).json({
        success: false,
        code: "INSTITUTE_NOT_AVAILABLE",
        message: "This institute is not currently available.",
      });
    }

    // Load only the account belonging to the resolved institute.
    // Use .lean() with an explicit projection; only query Role when the
    // authenticated user is a staff account with an assignedRole.
    const user = await User.findOne({
      _id: decoded.sub,
      instituteId,
    })
      .select(AUTH_USER_PROJECTION)
      .lean();

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User account not found for this institute.",
      });
    }

    if (user.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "Your account is suspended.",
      });
    }

    if (user.role === "staff" && user.assignedRole) {
      const assignedRole = await Role.findOne({
        _id: user.assignedRole,
        instituteId,
      })
        .select(AUTH_ROLE_PROJECTION)
        .lean();

      user.assignedRole = assignedRole || null;
    }

    req.user = user;

    return next();
  } catch (error) {
    return next(error);
  }
};

export const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this resource.",
      });
    }

    return next();
  };
};
