
import express from "express";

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

const router = express.Router();

// Login resolves the institute from the globally unique account email.
router.post("/login", login);

// Other institute auth routes use the established tenant context. In
// particular, refresh resolves its candidate institute from the selector
// cookie and then validates token ownership in the controller.
router.use(resolveInstitute);

router.post("/register", register);

router.post("/logout", logout);

router.post("/refresh", refresh);

router.post("/forgot-password", forgotPassword);

router.post("/reset-password", resetPassword);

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
