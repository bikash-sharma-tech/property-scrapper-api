import { UserPermission } from "../models/UserPermission.js";

export const getPermissionMatrix = async (userId) => {
  const permissions = await UserPermission.find({ userId }).lean();
  return permissions.map((item) => ({
    moduleCode: item.moduleCode,
    actions: item.actions
  }));
};

export const syncUserPermissions = async ({ organizationId, userId, permissions = [], updatedBy }) => {
  await UserPermission.deleteMany({ userId });

  if (!permissions.length) {
    return;
  }

  await UserPermission.insertMany(
    permissions.map((entry) => ({
      organizationId,
      userId,
      moduleCode: entry.moduleCode.toUpperCase(),
      actions: (entry.actions || []).map((action) => action.toLowerCase()),
      updatedBy
    }))
  );
};
