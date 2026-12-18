import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Role from "../models/Role.js";
import { getPlatformConnection } from "../config/platformDb.js";
import getInstituteModel from "../models/Institute.js";
import {
  createInstituteContext,
  resolveHostInstitute,
} from "../middleware/resolveInstitute.middleware.js";
import { getPlatformBaseDomain } from "../utils/instituteDomain.js";
import {
  clearInstituteDomainCookie,
  setInstituteDomainCookie,
} from "../utils/instituteDomainCookie.js";

import {
  ROLES,
  ACCOUNT_STATUS,
  createAccessToken,
  createRefreshToken,
  generateRandomToken,
  hashToken,
  sanitizeUser,
} from "../utils/auth.js";

const getCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",

    // Refresh cookie lifetime matches the existing
    // 7-day refresh-token policy.
    maxAge: 7 * 24 * 60 * 60 * 1000,

    path: "/api/auth",
  };
};

const clearCookieOptions = () => {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/api/auth",
  };
};

const setRefreshCookie = (res, refreshToken) => {
  res.cookie(
    process.env.COOKIE_NAME || "ems_refresh_token",
    refreshToken,
    getCookieOptions()
  );
};

const clearRefreshCookie = (res) => {
  res.clearCookie(
    process.env.COOKIE_NAME || "ems_refresh_token",
    clearCookieOptions()
  );
};

const buildAuthResponse = (user) => {
  const accessToken = createAccessToken(user);

  return {
    accessToken,
    user: sanitizeUser(user),
  };
};

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// export const register = async (req, res, next) => {
//   try {
//     const { name, email, password, phone } = req.body;

//     if (!name || !email || !password) {
//       return res.status(400).json({
//         success: false,
//         message: "Name, email and password are required.",
//       });
//     }

//     if (password.length < 8) {
//       return res.status(400).json({
//         success: false,
//         message: "Password must contain at least 8 characters.",
//       });
//     }

//     const normalizedEmail = email.trim().toLowerCase();

//     const existingUser = await User.findOne({
//       email: normalizedEmail,
//     });

//     if (existingUser) {
//       return res.status(409).json({
//         success: false,
//         message: "An account with this email already exists.",
//       });
//     }

//     const user = await User.create({
//       name: name.trim(),
//       email: normalizedEmail,
//       password,
//       phone: phone || "",
//       role: ROLES.STUDENT,
//       status: ACCOUNT_STATUS.ACTIVE,
//     });

//     return res.status(201).json({
//       success: true,
//       message: "Student account created successfully.",
//       user: sanitizeUser(user),
//     });
//   } catch (error) {
//     next(error);
//   }
// };



export const register = async (req, res) => {
  return res.status(403).json({
    success: false,
    message:
      "Public registration is disabled. Please contact your institute administrator to create an account.",
  });
};



export const login = async (req, res, next) => {
  try {
    const { email, password, role } = req.body;

    const allowedLoginRoles = [
      ROLES.ADMIN,
      ROLES.STAFF,
      ROLES.STUDENT,
    ];

    if (!role || !allowedLoginRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid portal: Admin, Staff, or Student.",
      });
    }

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // If accessed via a dedicated institute subdomain, custom domain, or
    // reserved platform host, resolve and enforce the host institute context
    // before authenticating credentials.
    const hostResolution = await resolveHostInstitute(req);

    if (hostResolution.error) {
      return res.status(hostResolution.error.status).json({
        success: false,
        code: hostResolution.error.code,
        message: hostResolution.error.message,
      });
    }

    const hostInstitute = hostResolution.institute;

    // User accounts live in one shared collection with a globally unique
    // normalized email index. The account's stored instituteId is the trusted
    // mapping; browser-supplied institute IDs and domains are ignored.
    const userCandidates = await User.find({ email: normalizedEmail })
      .limit(2)
      .select("+password +refreshTokenHash")
      .populate({
        path: "assignedRole",
        select: "name label permissions isActive roleType isSystem",
      });

    const candidates = userCandidates.length
      ? userCandidates
      : await User.find({
        email: { $regex: `^${escapeRegExp(normalizedEmail)}$`, $options: "i" },
      })
        .limit(2)
        .select("+password +refreshTokenHash")
        .populate({
          path: "assignedRole",
          select: "name label permissions isActive roleType isSystem",
        });

    // A malformed legacy database without the unique index must not select an
    // arbitrary institute if duplicate identities are found.
    if (candidates.length !== 1 || !candidates[0].instituteId) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const user = candidates[0];

    const passwordMatched = await user.comparePassword(password);

    if (!passwordMatched) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    // On dedicated institute subdomains or custom domains, reject accounts
    // belonging to a different institute.
    if (
      hostInstitute &&
      String(user.instituteId) !== String(hostInstitute._id)
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const institute =
      hostInstitute ||
      (await getInstituteModel(getPlatformConnection())
        .findById(user.instituteId)
        .lean());

    if (!institute || String(user.instituteId) !== String(institute._id)) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    req.institute = createInstituteContext(institute);

    if (user.role !== role) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    if (user.status !== ACCOUNT_STATUS.ACTIVE) {
      return res.status(403).json({
        success: false,
        message:
          "Your account is suspended. Please contact the administrator.",
      });
    }

    // Reveal institute availability only after valid credentials.
    if (
      req.institute.status !== "active" ||
      req.institute.provisioningStatus !== "ready"
    ) {
      return res.status(403).json({
        success: false,
        code: "INSTITUTE_NOT_AVAILABLE",
        message:
          "This institute is not active or its provisioning is incomplete. Please contact the platform administrator.",
      });
    }

    const accessToken = createAccessToken(user);
    const refreshToken = createRefreshToken(user);

    user.refreshTokenHash = hashToken(refreshToken);
    user.lastLoginAt = new Date();

    await user.save();

    setRefreshCookie(res, refreshToken);
    setInstituteDomainCookie(res, String(req.institute.instituteId));

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      data: {
        accessToken,
        user: sanitizeUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
};




export const refresh = async (req, res, next) => {
  try {
    const cookieName =
      process.env.COOKIE_NAME || "ems_refresh_token";

    const refreshToken = req.cookies?.[cookieName];

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        message: "Refresh token not found.",
      });
    }

    const decoded = jwt.verify(
      refreshToken,
      process.env.JWT_REFRESH_SECRET
    );

    if (decoded.type !== "refresh") {
      clearRefreshCookie(res);

      return res.status(401).json({
        success: false,
        message: "Invalid refresh token.",
      });
    }

    const instituteId = req.institute?.instituteId;

    if (
      !instituteId ||
      !decoded.instituteId ||
      String(decoded.instituteId) !== String(instituteId)
    ) {
      clearRefreshCookie(res);
      clearInstituteDomainCookie(res);

      return res.status(401).json({
        success: false,
        code: "INSTITUTE_SESSION_MISMATCH",
        message:
          "This session does not belong to the current institute. Please sign in again.",
      });
    }

    if (
      req.institute.status !== "active" ||
      req.institute.provisioningStatus !== "ready"
    ) {
      clearRefreshCookie(res);

      return res.status(403).json({
        success: false,
        code: "INSTITUTE_NOT_AVAILABLE",
        message: "This institute is not currently available.",
      });
    }

    const user = await User.findOne({
      _id: decoded.sub,
      instituteId,
    })
      .select("+refreshTokenHash")
      .populate({
        path: "assignedRole",
        select: "name label permissions isActive roleType isSystem",
      });

    if (!user) {
      clearRefreshCookie(res);

      return res.status(401).json({
        success: false,
        message: "User account not found for this institute.",
      });
    }

    if (user.status !== ACCOUNT_STATUS.ACTIVE) {
      clearRefreshCookie(res);

      return res.status(403).json({
        success: false,
        message: "Your account is suspended.",
      });
    }

    const incomingHash = hashToken(refreshToken);

    if (
      !user.refreshTokenHash ||
      user.refreshTokenHash !== incomingHash
    ) {
      clearRefreshCookie(res);

      return res.status(401).json({
        success: false,
        message: "Refresh token is no longer valid.",
      });
    }

    // Preserve the original refresh-token expiration.
    const remainingSeconds =
      decoded.exp - Math.floor(Date.now() / 1000);

    if (remainingSeconds <= 0) {
      clearRefreshCookie(res);

      return res.status(401).json({
        success: false,
        message: "Your session has expired. Please log in again.",
        code: "SESSION_EXPIRED",
      });
    }

    // IMPORTANT:
    // Access token always receives its own 24-hour lifetime.
    // Do not pass the refresh token's remaining lifetime here.
    const newAccessToken = createAccessToken(user);

    // Refresh token retains its original absolute expiration.
    const newRefreshToken = createRefreshToken(
      user,
      `${remainingSeconds}s`
    );

    user.refreshTokenHash = hashToken(newRefreshToken);

    await user.save();

    setRefreshCookie(res, newRefreshToken);

    return res.status(200).json({
      success: true,
      data: {
        accessToken: newAccessToken,
        user: sanitizeUser(user),
      },
    });
  } catch (error) {
    if (
      error.name === "TokenExpiredError" ||
      error.name === "JsonWebTokenError" ||
      error.name === "NotBeforeError"
    ) {
      clearRefreshCookie(res);
      return res.status(401).json({
        success: false,
        message:
          error.name === "TokenExpiredError"
            ? "Refresh token expired. Please sign in again."
            : "Refresh token is invalid.",
      });
    }

    // Infrastructure failures must not revoke a valid browser session.
    return next(error);
  }
};




export const logout = async (req, res, next) => {
  try {
    const cookieName = process.env.COOKIE_NAME || "ems_refresh_token";

    const refreshToken = req.cookies[cookieName];

    if (refreshToken) {
      try {
        const decoded = jwt.verify(
          refreshToken,
          process.env.JWT_REFRESH_SECRET
        );

        const user = await User.findOne({ _id: decoded.sub, instituteId: req.institute?.instituteId }).select(
          "+refreshTokenHash"
        );

        if (user) {
          user.refreshTokenHash = null;
          await user.save();
        }
      } catch {
        // The refresh token may already be expired.
      }
    }

    clearRefreshCookie(res);
    clearInstituteDomainCookie(res);

    return res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    next(error);
  }
};

export const getMe = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: sanitizeUser(req.user),
  });
};


export const updateProfile = async (req, res, next) => {
  try {
    const name =
      typeof req.body.name === "string"
        ? req.body.name.trim()
        : "";

    const email =
      typeof req.body.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    const phone =
      typeof req.body.phone === "string"
        ? req.body.phone.trim()
        : "";

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Name must be between 2 and 100 characters.",
      });
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailPattern.test(email) || email.length > 254) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email address.",
      });
    }

    if (phone.length > 20) {
      return res.status(400).json({
        success: false,
        message: "Phone number cannot exceed 20 characters.",
      });
    }

    const existingUser = await User.findOne({
      email,
      instituteId: req.user.instituteId,
      _id: { $ne: req.user._id },
    }).select("_id");

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "This email address is already in use.",
      });
    }

    // const user = await User.findById(req.user._id);
    const user = await User.findOne({ _id: req.user._id, instituteId: req.institute?.instituteId }).populate({
      path: "assignedRole",
      select: "name label permissions isActive roleType isSystem",
      match: { instituteId: req.institute?.instituteId },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User account not found.",
      });
    }

    user.name = name;
    user.email = email;
    user.phone = phone;

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      data: {
        user: sanitizeUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
};


export const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required.",
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "New password must contain at least 8 characters.",
      });
    }

    const user = await User.findOne({ _id: req.user._id, instituteId: req.institute?.instituteId }).select("+password");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    const currentPasswordMatched =
      await user.comparePassword(currentPassword);

    if (!currentPasswordMatched) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    user.password = newPassword;
    user.refreshTokenHash = null;

    await user.save();

    clearRefreshCookie(res);

    return res.status(200).json({
      success: true,
      message:
        "Password changed successfully. Please sign in again.",
    });
  } catch (error) {
    next(error);
  }
};

const getTrustedResetBaseUrl = (req) => {
  const mode = req.instituteResolutionMode;
  const scheme = process.env.NODE_ENV === "production" ? "https" : req.protocol || "http";

  if (
    mode === "custom_domain" &&
    req.institute?.domain &&
    req.institute?.domainVerificationStatus === "verified" &&
    req.institute?.domainRoutingStatus === "verified" &&
    req.institute?.domainSslStatus === "active"
  ) {
    return `${scheme}://${req.institute.domain}`;
  }

  const baseDomain = getPlatformBaseDomain();
  if (mode === "subdomain" && baseDomain && req.institute?.slug) {
    return `${scheme}://${req.institute.slug}.${baseDomain}`;
  }

  const configured =
    process.env.FRONTEND_PUBLIC_URL ||
    process.env.FRONTEND_URL ||
    (process.env.NODE_ENV !== "production" ? "http://localhost:5173" : "");

  return String(configured || "").trim().replace(/\/+$/, "");
};

export const forgotPassword = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { email } = req.body;

    if (!instituteId) {
      return res.status(401).json({
        success: false,
        code: "INSTITUTE_SESSION_REQUIRED",
        message: "Institute context is required.",
      });
    }

    if (!email || typeof email !== "string") {
      return res.status(400).json({
        success: false,
        message: "Email is required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await User.findOne({
      email: normalizedEmail,
      instituteId,
    }).select("+passwordResetTokenHash +passwordResetExpires");

    const genericMessage =
      "If an account exists for this email, a password reset link has been generated.";

    if (!user) {
      return res.status(200).json({
        success: true,
        message: genericMessage,
      });
    }

    if (user.status !== ACCOUNT_STATUS.ACTIVE) {
      return res.status(200).json({
        success: true,
        message: genericMessage,
      });
    }

    const resetToken = generateRandomToken();

    user.passwordResetTokenHash = hashToken(resetToken);
    user.passwordResetExpires = new Date(
      Date.now() + 15 * 60 * 1000
    );

    await user.save();

    const resetBaseUrl = getTrustedResetBaseUrl(req);
    const resetUrl =
      `${resetBaseUrl}/reset-password?token=${resetToken}`;

    if (process.env.NODE_ENV !== "production") {
      console.log("\n======================================");
      console.log("PASSWORD RESET URL");
      console.log(resetUrl);
      console.log("======================================\n");
    }

    return res.status(200).json({
      success: true,
      message: genericMessage,
      ...(process.env.NODE_ENV !== "production"
        ? { devResetUrl: resetUrl }
        : {}),
    });
  } catch (error) {
    next(error);
  }
};

export const resetPassword = async (req, res, next) => {
  try {
    const instituteId = req.institute?.instituteId;
    const { token, newPassword } = req.body;

    if (!instituteId) {
      return res.status(401).json({
        success: false,
        code: "INSTITUTE_SESSION_REQUIRED",
        message: "Institute context is required.",
      });
    }

    if (!token || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Reset token and new password are required.",
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters.",
      });
    }

    const tokenHash = hashToken(token);

    const user = await User.findOne({
      instituteId,
      passwordResetTokenHash: tokenHash,
      passwordResetExpires: {
        $gt: new Date(),
      },
    }).select("+passwordResetTokenHash +passwordResetExpires");

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Reset token is invalid or expired.",
      });
    }

    user.password = newPassword;
    user.passwordResetTokenHash = null;
    user.passwordResetExpires = null;
    user.refreshTokenHash = null;

    await user.save();

    clearRefreshCookie(res);

    return res.status(200).json({
      success: true,
      message:
        "Password reset successfully. You can now sign in.",
    });
  } catch (error) {
    next(error);
  }
};



export const uploadStaffAvatar = async (req, res, next) => {
  try {
    if (req.user.role !== "staff") {
      return res.status(403).json({
        success: false,
        message: "Only staff members can upload a staff profile photo.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select a profile image.",
      });
    }

    const user = await User.findOne({ _id: req.user._id, instituteId: req.institute?.instituteId }).populate({
      path: "assignedRole",
      select: "name label permissions isActive roleType isSystem",
      match: { instituteId: req.institute?.instituteId },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Staff account not found.",
      });
    }

    user.avatar = `/uploads/staff/${req.file.filename}`;
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Profile photo updated successfully.",
      data: {
        user: sanitizeUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
};
