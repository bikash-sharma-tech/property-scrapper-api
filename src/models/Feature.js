import mongoose from "mongoose";

const featureSchema = new mongoose.Schema(
  {
    featureName: { type: String, required: true, trim: true },
    featureCode: { type: String, required: true, trim: true, uppercase: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" }
  },
  { timestamps: true }
);

featureSchema.index({ featureCode: 1 }, { unique: true });

export const Feature = mongoose.model("Feature", featureSchema);
