import mongoose from "mongoose";

const planSchema = new mongoose.Schema(
  {
    planName: { type: String, required: true, unique: true },
    planCode: { type: String, required: true, unique: true, uppercase: true, trim: true },
    price: { type: Number, required: true },
    validityDays: { type: Number, required: true },
    maxSubUsers: { type: Number, required: true },
    dailyJobLimit: { type: Number, required: true },
    monthlyJobLimit: { type: Number, required: true },
    monthlyRecordLimit: { type: Number, required: true },
    csvExportAllowed: { type: Boolean, default: false },
    aiNormalizationAllowed: { type: Boolean, default: false },
    maxSourceWebsites: { type: Number, required: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" }
  },
  { timestamps: true }
);

planSchema.index({ status: 1, planCode: 1 });

export const Plan = mongoose.model("Plan", planSchema);
