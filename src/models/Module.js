import mongoose from "mongoose";

const moduleSchema = new mongoose.Schema(
  {
    moduleName: { type: String, required: true, trim: true },
    moduleCode: { type: String, required: true, trim: true, uppercase: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" }
  },
  { timestamps: true }
);

moduleSchema.index({ moduleCode: 1 }, { unique: true });

export const Module = mongoose.model("Module", moduleSchema);
