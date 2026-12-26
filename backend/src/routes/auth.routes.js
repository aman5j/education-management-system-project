
import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

import {
  register,
  login,
  logout,
  refresh,
  getMe,
  updateProfile,
  forgotPassword,
  resetPassword,
  changePassword,
  uploadStaffAvatar,
} from "../controllers/auth.controller.js";

import staffAvatarUpload from "../middleware/staffAvatarUpload.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { resolveInstitute } from "../middleware/resolveInstitute.middleware.js";
import { getTrustedClientIp } from "../utils/edgeProxy.js";

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const createAuthLimiter = ({ limit, message }) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    skip: () => process.env.NODE_ENV === "test",
    keyGenerator: (req) => {
      const clientIp = getTrustedClientIp(req);
      return !clientIp || clientIp === "unknown"
        ? "unknown"
        : ipKeyGenerator(clientIp);
    },
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      message,
    },
  });

const authLoginLimiter = createAuthLimiter({
  limit: parsePositiveInt(process.env.AUTH_LOGIN_RATE_LIMIT, 20),
  message: "Too many login attempts. Please try again later.",
});

const authAccountLimiter = createAuthLimiter({
  limit: parsePositiveInt(process.env.AUTH_ACCOUNT_RATE_LIMIT, 15),
  message: "Too many authentication requests. Please try again later.",
});

const router = express.Router();

// Login resolves the institute from the globally unique account email.
router.post("/login", authLoginLimiter, login);

// Other institute auth routes use the established tenant context. In
// particular, refresh resolves its candidate institute from the selector
// cookie and then validates token ownership in the controller.
router.use(resolveInstitute);

router.post("/register", authAccountLimiter, register);

router.post("/logout", logout);

router.post("/refresh", refresh);

router.post("/forgot-password", authAccountLimiter, forgotPassword);

router.post("/reset-password", authAccountLimiter, resetPassword);

router.get("/me", authenticate, getMe);

router.put("/profile", authenticate, updateProfile);

router.post(
  "/profile/avatar",
  authenticate,
  staffAvatarUpload.single("avatar"),
  uploadStaffAvatar
);

router.put(
  "/change-password",
  authenticate,
  changePassword
);

export default router;
