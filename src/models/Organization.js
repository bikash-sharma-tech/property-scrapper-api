import mongoose from "mongoose";

const organizationSchema = new mongoose.Schema(
  {
    organizationName: { type: String, required: true, trim: true },
    logo: { type: String, default: "" },
    spocName: { type: String, required: true, trim: true },
    spocMobile: { type: String, required: true, trim: true },
    organizationEmail: { type: String, required: true, trim: true, lowercase: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true }
);

organizationSchema.index({ organizationName: 1 });
organizationSchema.index({ status: 1, createdAt: -1 });

export const Organization = mongoose.model("Organization", organizationSchema);
