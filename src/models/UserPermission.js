import mongoose from "mongoose";

const userPermissionSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    moduleCode: { type: String, required: true, uppercase: true, trim: true },
    actions: [{ type: String, lowercase: true, trim: true }],
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true }
);

userPermissionSchema.index({ userId: 1, moduleCode: 1 }, { unique: true });

export const UserPermission = mongoose.model("UserPermission", userPermissionSchema);
