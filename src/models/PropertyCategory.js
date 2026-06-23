import mongoose from "mongoose";

const propertyCategorySchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", default: null },
    categoryName: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true }
);

propertyCategorySchema.index({ organizationId: 1, categoryName: 1 }, { unique: true });
propertyCategorySchema.index({ isDefault: 1, status: 1 });

export const PropertyCategory = mongoose.model("PropertyCategory", propertyCategorySchema);
