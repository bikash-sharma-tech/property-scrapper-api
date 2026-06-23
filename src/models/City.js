import mongoose from "mongoose";

const citySchema = new mongoose.Schema(
  {
    stateId: { type: mongoose.Schema.Types.ObjectId, ref: "State", required: true },
    cityName: { type: String, required: true, trim: true },
    cityCode: { type: String, required: true, trim: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" }
  },
  { timestamps: true }
);

citySchema.index({ stateId: 1, cityName: 1 });
citySchema.index({ stateId: 1, cityCode: 1 }, { unique: true });

export const City = mongoose.model("City", citySchema);
