import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", default: null },
    organizationPlanId: { type: mongoose.Schema.Types.ObjectId, ref: "OrganizationPlan", default: null },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    mobile: { type: String, required: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["super_admin", "org_admin", "org_user"], required: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    lastLoginAt: { type: Date, default: null }
  },
  { timestamps: { createdAt: "createdAt", updatedAt: true } }
);

userSchema.index({ role: 1, status: 1 });
userSchema.index({ organizationId: 1, email: 1 }, { unique: true });
userSchema.index({ organizationPlanId: 1, status: 1 });

export const User = mongoose.model("User", userSchema);
