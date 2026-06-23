import mongoose from "mongoose";

const auditLogSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", default: null },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    entityType: { type: String, required: true, trim: true },
    entityId: { type: String, required: true, trim: true },
    action: { type: String, required: true, trim: true },
    payload: { type: Object, default: {} }
  },
  { timestamps: true }
);

auditLogSchema.index({ organizationId: 1, createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1 });

export const AuditLog = mongoose.model("AuditLog", auditLogSchema);
