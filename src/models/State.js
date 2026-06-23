import mongoose from "mongoose";

const stateSchema = new mongoose.Schema(
  {
    stateName: { type: String, required: true, trim: true },
    stateCode: { type: String, required: true, trim: true },
    country: { type: String, default: "India" },
    status: { type: String, enum: ["active", "inactive"], default: "active" }
  },
  { timestamps: true }
);

stateSchema.index({ stateCode: 1 }, { unique: true });
stateSchema.index({ stateName: 1 });

export const State = mongoose.model("State", stateSchema);
