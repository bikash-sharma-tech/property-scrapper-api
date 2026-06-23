import bcrypt from "bcryptjs";
import express from "express";
import { City } from "../../models/City.js";
import { Feature } from "../../models/Feature.js";
import { Module } from "../../models/Module.js";
import { PropertyType } from "../../models/PropertyType.js";
import { State } from "../../models/State.js";
import { User } from "../../models/User.js";
import { requireRole } from "../../middlewares/authMiddleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { createAuditLog } from "../../utils/audit.js";
import { HttpError } from "../../utils/httpError.js";
import { getMastersPayload } from "../../utils/masters.js";
import { buildPaginatedResponse, buildSortStage, escapeRegex, parsePaginationQuery } from "../../utils/pagination.js";
import { getPermissionMatrix, syncUserPermissions } from "../../utils/permissions.js";
import { getActiveOrganizationPlan, getPlanById } from "../../utils/usage.js";
import { masterSchema, workspaceUserSchema } from "../../validators/adminValidators.js";

const router = express.Router();

const buildMasterConfig = (type, organizationId, filters = {}) => {
  if (type === "states") {
    return {
      model: State,
      query: {},
      searchFields: ["stateName", "stateCode"],
      sortMap: { stateName: "stateName", stateCode: "stateCode", status: "status", createdAt: "createdAt" }
    };
  }

  if (type === "cities") {
    return {
      model: City,
      query: filters.stateId ? { stateId: filters.stateId } : {},
      searchFields: ["cityName", "cityCode"],
      sortMap: { cityName: "cityName", cityCode: "cityCode", status: "status", createdAt: "createdAt" }
    };
  }

  if (type === "propertyTypes") {
    return {
      model: PropertyType,
      query: { $or: [{ isDefault: true }, { organizationId }] },
      searchFields: ["propertyTypeName"],
      sortMap: { propertyTypeName: "propertyTypeName", status: "status", createdAt: "createdAt" }
    };
  }

  if (type === "modules") {
    return {
      model: Module,
      query: {},
      searchFields: ["moduleName", "moduleCode"],
      sortMap: { moduleName: "moduleName", moduleCode: "moduleCode", status: "status", createdAt: "createdAt" }
    };
  }

  if (type === "features") {
    return {
      model: Feature,
      query: {},
      searchFields: ["featureName", "featureCode"],
      sortMap: { featureName: "featureName", featureCode: "featureCode", status: "status", createdAt: "createdAt" }
    };
  }

  throw new HttpError(400, "Unsupported master type.");
};

router.use(requireRole("org_admin", "org_user"));

router.get(
  "/users",
  asyncHandler(async (req, res) => {
    const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
      defaultSortBy: "createdAt",
      defaultSortOrder: "desc"
    });
    const query = {
      organizationId: req.user.organizationId,
      role: { $in: ["org_admin", "org_user"] }
    };

    if (q) {
      query.$or = [
        { name: { $regex: escapeRegex(q), $options: "i" } },
        { email: { $regex: escapeRegex(q), $options: "i" } },
        { mobile: { $regex: escapeRegex(q), $options: "i" } },
        { role: { $regex: escapeRegex(q), $options: "i" } }
      ];
    }

    const [users, total] = await Promise.all([
      User.find(query)
        .sort(
          buildSortStage(
            sortBy,
            sortOrder,
            {
              name: "name",
              email: "email",
              mobile: "mobile",
              role: "role",
              status: "status",
              createdAt: "createdAt"
            },
            { createdAt: -1 }
          )
        )
        .skip(skip)
        .limit(pageSize)
        .lean(),
      User.countDocuments(query)
    ]);

    const usersWithPermissions = await Promise.all(
      users.map(async (user) => ({
        ...user,
        permissions: await getPermissionMatrix(user._id)
      }))
    );

    res.json(buildPaginatedResponse({ records: usersWithPermissions, total, page, pageSize }));
  })
);

router.post(
  "/users",
  requireRole("org_admin"),
  asyncHandler(async (req, res) => {
    const payload = workspaceUserSchema.parse(req.body);
    const existing = await User.findOne({ email: payload.email });
    if (existing) {
      throw new HttpError(409, "Email is already in use.");
    }

    const organizationPlan = await getActiveOrganizationPlan(req.user.organizationId);
    const plan = organizationPlan ? await getPlanById(organizationPlan.planId) : null;
    const currentUserCount = await User.countDocuments({
      organizationId: req.user.organizationId,
      role: { $in: ["org_admin", "org_user"] }
    });

    if (plan && currentUserCount >= plan.maxSubUsers + 1) {
      throw new HttpError(403, "Maximum sub-user limit reached for the assigned plan.");
    }

    const user = await User.create({
      organizationId: req.user.organizationId,
      organizationPlanId: req.user.organizationPlanId,
      name: payload.name,
      email: payload.email,
      mobile: payload.mobile,
      passwordHash: await bcrypt.hash(payload.password, 10),
      role: payload.role,
      status: payload.status,
      createdBy: req.user._id
    });

    await syncUserPermissions({
      organizationId: req.user.organizationId,
      userId: user._id,
      permissions: payload.permissions || [],
      updatedBy: req.user._id
    });

    await createAuditLog({
      organizationId: req.user.organizationId,
      actorUserId: req.user._id,
      entityType: "USER",
      entityId: user._id.toString(),
      action: "CREATE",
      payload
    });

    res.status(201).json({
      ...user.toObject(),
      permissions: await getPermissionMatrix(user._id)
    });
  })
);

router.put(
  "/users/:id",
  requireRole("org_admin"),
  asyncHandler(async (req, res) => {
    const payload = workspaceUserSchema.partial().parse(req.body);
    const user = await User.findOne({
      _id: req.params.id,
      organizationId: req.user.organizationId,
      role: { $in: ["org_admin", "org_user"] }
    });

    if (!user) {
      throw new HttpError(404, "User not found.");
    }

    if (payload.email && payload.email !== user.email) {
      const existing = await User.findOne({ email: payload.email }).lean();
      if (existing) {
        throw new HttpError(409, "Email is already in use.");
      }
    }

    Object.assign(user, {
      name: payload.name ?? user.name,
      email: payload.email ?? user.email,
      mobile: payload.mobile ?? user.mobile,
      role: payload.role ?? user.role,
      status: payload.status ?? user.status
    });

    if (payload.password) {
      user.passwordHash = await bcrypt.hash(payload.password, 10);
    }

    await user.save();

    if (payload.permissions) {
      await syncUserPermissions({
        organizationId: req.user.organizationId,
        userId: user._id,
        permissions: payload.permissions,
        updatedBy: req.user._id
      });
    }

    await createAuditLog({
      organizationId: req.user.organizationId,
      actorUserId: req.user._id,
      entityType: "USER",
      entityId: user._id.toString(),
      action: "UPDATE",
      payload
    });

    res.json({
      ...user.toObject(),
      permissions: await getPermissionMatrix(user._id)
    });
  })
);

router.patch(
  "/users/:id/status",
  requireRole("org_admin"),
  asyncHandler(async (req, res) => {
    const user = await User.findOne({
      _id: req.params.id,
      organizationId: req.user.organizationId,
      role: { $in: ["org_admin", "org_user"] }
    });

    if (!user) {
      throw new HttpError(404, "User not found.");
    }

    user.status = req.body?.status || user.status;
    await user.save();

    await createAuditLog({
      organizationId: req.user.organizationId,
      actorUserId: req.user._id,
      entityType: "USER",
      entityId: user._id.toString(),
      action: "STATUS_CHANGE",
      payload: { status: user.status }
    });

    res.json(user);
  })
);

router.delete(
  "/users/:id",
  requireRole("org_admin"),
  asyncHandler(async (req, res) => {
    const user = await User.findOne({
      _id: req.params.id,
      organizationId: req.user.organizationId,
      role: { $in: ["org_admin", "org_user"] }
    });

    if (!user) {
      throw new HttpError(404, "User not found.");
    }

    await user.deleteOne();

    await createAuditLog({
      organizationId: req.user.organizationId,
      actorUserId: req.user._id,
      entityType: "USER",
      entityId: user._id.toString(),
      action: "DELETE",
      payload: {}
    });

    res.json({ message: "User deleted." });
  })
);

router.get(
  "/masters",
  asyncHandler(async (req, res) => {
    res.json(await getMastersPayload({ organizationId: req.user.organizationId }));
  })
);

router.get(
  "/masters/:type",
  asyncHandler(async (req, res) => {
    const { model, query: scopedQuery, searchFields, sortMap } = buildMasterConfig(
      req.params.type,
      req.user.organizationId,
      { stateId: req.query.stateId }
    );
    const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
      defaultSortBy: Object.keys(sortMap)[0],
      defaultSortOrder: "asc"
    });
    const query = { ...scopedQuery };

    if (q) {
      query.$and = [
        ...(query.$and || []),
        {
          $or: searchFields.map((field) => ({
            [field]: { $regex: escapeRegex(q), $options: "i" }
          }))
        }
      ];
    }

    const [records, total] = await Promise.all([
      model.find(query)
        .sort(buildSortStage(sortBy, sortOrder, sortMap, { [sortMap[Object.keys(sortMap)[0]]]: 1 }))
        .skip(skip)
        .limit(pageSize)
        .lean(),
      model.countDocuments(query)
    ]);

    res.json(buildPaginatedResponse({ records, total, page, pageSize }));
  })
);

router.post(
  "/masters",
  requireRole("org_admin"),
  asyncHandler(async (req, res) => {
    const payload = masterSchema.parse(req.body);

    if (payload.type === "propertyType") {
      const item = await PropertyType.create({
        organizationId: req.user.organizationId,
        propertyTypeName: payload.name,
        isDefault: false,
        status: payload.status,
        createdBy: req.user._id
      });

      await createAuditLog({
        organizationId: req.user.organizationId,
        actorUserId: req.user._id,
        entityType: "PROPERTY_TYPE",
        entityId: item._id.toString(),
        action: "CREATE",
        payload
      });

      return res.status(201).json(item);
    }
    throw new HttpError(400, "Workspace can only create property types.");
  })
);

export default router;
