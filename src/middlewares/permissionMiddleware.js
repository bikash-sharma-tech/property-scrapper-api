import { UserPermission } from "../models/UserPermission.js";
import { HttpError } from "../utils/httpError.js";

export const requireModuleAction = (moduleCode, action = "view") => async (req, _res, next) => {
  if (!req.user) {
    return next(new HttpError(401, "Authentication required."));
  }

  if (req.user.role === "super_admin" || req.user.role === "org_admin") {
    return next();
  }

  const permission = await UserPermission.findOne({
    userId: req.user._id,
    moduleCode: moduleCode.toUpperCase()
  }).lean();

  if (!permission || !permission.actions.includes(action.toLowerCase())) {
    return next(new HttpError(403, "You do not have permission for this module action."));
  }

  next();
};
