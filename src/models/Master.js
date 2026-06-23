import mongoose from "mongoose";

const masterSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["state", "city", "propertyType", "listingType", "category"],
      required: true
    },
    name: { type: String, required: true },
    state: { type: String, default: "" },
    status: { type: String, enum: ["active", "inactive"], default: "active" }
  },
  { timestamps: true }
);

masterSchema.index({ type: 1, name: 1, state: 1 }, { unique: true });
masterSchema.index({ type: 1, status: 1, name: 1 });

export const Master = mongoose.model("Master", masterSchema);
