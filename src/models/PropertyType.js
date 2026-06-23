import mongoose from "mongoose";

const propertyTypeSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", default: null },
    propertyTypeName: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true }
);

propertyTypeSchema.index({ organizationId: 1, propertyTypeName: 1 }, { unique: true });
propertyTypeSchema.index({ isDefault: 1, status: 1 });

export const PropertyType = mongoose.model("PropertyType", propertyTypeSchema);
