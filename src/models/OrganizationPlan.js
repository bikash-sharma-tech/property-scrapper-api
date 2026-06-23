import mongoose from "mongoose";

const organizationPlanSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", required: true },
    validityStartDate: { type: Date, required: true },
    validityEndDate: { type: Date, required: true },
    status: { type: String, enum: ["active", "inactive", "expired"], default: "active" },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true }
);

organizationPlanSchema.index({ organizationId: 1, status: 1, validityEndDate: -1 });

export const OrganizationPlan = mongoose.model("OrganizationPlan", organizationPlanSchema);
