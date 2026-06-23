import bcrypt from "bcryptjs";
import express from "express";
import { Organization } from "../../models/Organization.js";
import { RefreshToken } from "../../models/RefreshToken.js";
import { User } from "../../models/User.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { HttpError } from "../../utils/httpError.js";
import { getPermissionMatrix } from "../../utils/permissions.js";
import { signAccessToken, signRefreshToken } from "../../utils/tokens.js";
import { getActiveOrganizationPlan, getPlanById } from "../../utils/usage.js";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema
} from "../../validators/authValidators.js";

const router = express.Router();

router.post(
  "/login",
  asyncHandler(async (req, res) => {
    const payload = loginSchema.parse(req.body);
    const user = await User.findOne({ email: payload.email });

    if (!user || !(await bcrypt.compare(payload.password, user.passwordHash))) {
      throw new HttpError(401, "Invalid email or password.");
    }

    if (user.status !== "active") {
      throw new HttpError(403, "This account is not active.");
    }

    let organization = null;
    let plan = null;
    let permissions = [];

    if (user.organizationId) {
      organization = await Organization.findById(user.organizationId).lean();
      if (!organization || organization.status !== "active") {
        throw new HttpError(403, "Organization is inactive.");
      }

      const organizationPlan = await getActiveOrganizationPlan(user.organizationId);
      plan = organizationPlan ? await getPlanById(organizationPlan.planId) : null;
      permissions = await getPermissionMatrix(user._id);
    }

    user.lastLoginAt = new Date();
    await user.save();

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    await RefreshToken.create({ userId: user._id, token: refreshToken, createdAt: new Date().toISOString() });

    res.json({
      accessToken,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: user.organizationId,
        organizationName: organization?.organizationName || null,
        organizationStatus: organization?.status || null,
        plan,
        permissions
      }
    });
  })
);

router.post(
  "/refresh-token",
  asyncHandler(async (req, res) => {
    const token = req.body?.refreshToken;
    if (!token) {
      throw new HttpError(401, "Refresh token is required.");
    }

    let payload;
    try {
      payload = jwt.verify(token, env.jwtRefreshSecret);
    } catch {
      throw new HttpError(401, "Refresh token expired or invalid.");
    }

    const saved = await RefreshToken.findOne({ token });
    if (!saved) {
      throw new HttpError(401, "Refresh token not recognized.");
    }

    const user = await User.findById(saved.userId);
    if (!user || payload.sub !== user._id.toString()) {
      throw new HttpError(401, "User not found for refresh token.");
    }
    if (user.status !== "active") {
      throw new HttpError(403, "This account is not active.");
    }

    let organization = null;
    let plan = null;
    let permissions = [];

    if (user.organizationId) {
      organization = await Organization.findById(user.organizationId).lean();
      if (!organization || organization.status !== "active") {
        throw new HttpError(403, "Organization is inactive.");
      }

      const organizationPlan = await getActiveOrganizationPlan(user.organizationId);
      plan = organizationPlan ? await getPlanById(organizationPlan.planId) : null;
      permissions = await getPermissionMatrix(user._id);
    }

    res.json({
      accessToken: signAccessToken(user),
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: user.organizationId,
        organizationName: organization?.organizationName || null,
        organizationStatus: organization?.status || null,
        plan,
        permissions
      }
    });
  })
);

router.post(
  "/forgot-password",
  asyncHandler(async (req, res) => {
    const payload = forgotPasswordSchema.parse(req.body);
    const user = await User.findOne({ email: payload.email });

    res.json({
      message: user
        ? "Password reset request accepted. In production this would send an email."
        : "If the account exists, reset instructions will be sent."
    });
  })
);

router.post(
  "/reset-password",
  asyncHandler(async (req, res) => {
    const payload = resetPasswordSchema.parse(req.body);
    const user = await User.findOne({ email: payload.email });
    if (!user) {
      throw new HttpError(404, "User not found.");
    }
    user.passwordHash = await bcrypt.hash(payload.newPassword, 10);
    await user.save();
    res.json({ message: "Password reset successfully." });
  })
);

export default router;
