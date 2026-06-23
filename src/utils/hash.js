import crypto from "crypto";

export const createPropertyHash = (...parts) =>
  crypto.createHash("sha256").update(parts.filter(Boolean).join("|")).digest("hex");
