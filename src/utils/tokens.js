import crypto from "crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export const signAccessToken = (user) =>
  jwt.sign(
    {
      sub: user._id?.toString?.() || user.id,
      role: user.role,
      email: user.email
    },
    env.jwtSecret,
    { expiresIn: "1h" }
  );

export const signRefreshToken = (user) =>
  jwt.sign(
    {
      sub: user._id?.toString?.() || user.id,
      role: user.role,
      jti: crypto.randomUUID()
    },
    env.jwtRefreshSecret,
    { expiresIn: "7d" }
  );
