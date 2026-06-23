import mongoose from "mongoose";

const refreshTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    token: { type: String, required: true, unique: true },
    createdAt: { type: Date, default: Date.now }
  },
  { versionKey: false }
);

export const RefreshToken = mongoose.model("RefreshToken", refreshTokenSchema);
