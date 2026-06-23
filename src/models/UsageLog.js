import mongoose from "mongoose";

const usageLogSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    date: { type: Date, required: true },
    jobsUsed: { type: Number, default: 0 },
    recordsCollected: { type: Number, default: 0 },
    exportsUsed: { type: Number, default: 0 },
    apiCallsUsed: { type: Number, default: 0 }
  },
  { timestamps: true }
);

usageLogSchema.index({ organizationId: 1, date: -1 });
usageLogSchema.index({ userId: 1, date: -1 });

export const UsageLog = mongoose.model("UsageLog", usageLogSchema);
