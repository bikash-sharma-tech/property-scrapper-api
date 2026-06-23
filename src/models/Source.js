import mongoose from "mongoose";

const sourceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    sourceName: { type: String, required: true },
    rootUrl: { type: String, required: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true }
);

sourceSchema.index({ organizationId: 1, status: 1 });
sourceSchema.index({ organizationId: 1, rootUrl: 1 }, { unique: true });

export const Source = mongoose.model("Source", sourceSchema);
