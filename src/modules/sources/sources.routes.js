import express from "express";
import { Source } from "../../models/Source.js";
import { requireModuleAction } from "../../middlewares/permissionMiddleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { createAuditLog } from "../../utils/audit.js";
import { HttpError } from "../../utils/httpError.js";
import { buildPaginatedResponse, buildSortStage, escapeRegex, parsePaginationQuery } from "../../utils/pagination.js";
import { assertOrganizationCanAddSource } from "../../utils/usage.js";
import { sourceSchema } from "../../validators/adminValidators.js";

const router = express.Router();

const getScopedSource = async (sourceId, user) => {
  const query =
    user.role === "super_admin"
      ? { _id: sourceId }
      : { _id: sourceId, organizationId: user.organizationId };
  return Source.findOne(query);
};

router.get(
  "/",
  requireModuleAction("SOURCE_MANAGEMENT", "view"),
  asyncHandler(async (req, res) => {
    const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
      defaultSortBy: "createdAt",
      defaultSortOrder: "desc"
    });
    const query = req.user.role === "super_admin" ? {} : { organizationId: req.user.organizationId };

    if (q) {
      query.$or = [
        { sourceName: { $regex: escapeRegex(q), $options: "i" } },
        { rootUrl: { $regex: escapeRegex(q), $options: "i" } },
        { status: { $regex: escapeRegex(q), $options: "i" } }
      ];
    }

    const sort = buildSortStage(
      sortBy,
      sortOrder,
      {
        sourceName: "sourceName",
        rootUrl: "rootUrl",
        status: "status",
        createdAt: "createdAt"
      },
      { createdAt: -1 }
    );

    const [records, total] = await Promise.all([
      Source.find(query).sort(sort).skip(skip).limit(pageSize).lean(),
      Source.countDocuments(query)
    ]);

    res.json(buildPaginatedResponse({ records, total, page, pageSize }));
  })
);

router.post(
  "/",
  requireModuleAction("SOURCE_MANAGEMENT", "create"),
  asyncHandler(async (req, res) => {
    const payload = sourceSchema.parse(req.body);
    await assertOrganizationCanAddSource(req.user.organizationId);
    const existing = await Source.findOne({ organizationId: req.user.organizationId, rootUrl: payload.rootUrl }).lean();
    if (existing) {
      throw new HttpError(409, "This source already exists for the organization.");
    }
    const source = await Source.create({
      organizationId: req.user.organizationId,
      sourceName: payload.sourceName,
      rootUrl: payload.rootUrl,
      status: payload.status,
      createdBy: req.user._id,
      updatedBy: req.user._id
    });

    await createAuditLog({
      organizationId: req.user.organizationId,
      actorUserId: req.user._id,
      entityType: "SOURCE",
      entityId: source._id.toString(),
      action: "CREATE",
      payload
    });

    res.status(201).json(source);
  })
);

router.put(
  "/:id",
  requireModuleAction("SOURCE_MANAGEMENT", "edit"),
  asyncHandler(async (req, res) => {
    const payload = sourceSchema.partial().parse(req.body);
    const source = await getScopedSource(req.params.id, req.user);
    if (!source) {
      throw new HttpError(404, "Source not found.");
    }
    Object.assign(source, {
      sourceName: payload.sourceName ?? source.sourceName,
      rootUrl: payload.rootUrl ?? source.rootUrl,
      status: payload.status ?? source.status,
      updatedBy: req.user._id
    });
    await source.save();

    await createAuditLog({
      organizationId: source.organizationId,
      actorUserId: req.user._id,
      entityType: "SOURCE",
      entityId: source._id.toString(),
      action: "UPDATE",
      payload
    });

    res.json(source);
  })
);

router.patch(
  "/:id/status",
  requireModuleAction("SOURCE_MANAGEMENT", "edit"),
  asyncHandler(async (req, res) => {
    const source = await getScopedSource(req.params.id, req.user);
    if (!source) {
      throw new HttpError(404, "Source not found.");
    }
    source.status = req.body?.status || source.status;
    source.updatedBy = req.user._id;
    await source.save();

    await createAuditLog({
      organizationId: source.organizationId,
      actorUserId: req.user._id,
      entityType: "SOURCE",
      entityId: source._id.toString(),
      action: "STATUS_CHANGE",
      payload: { status: source.status }
    });

    res.json(source);
  })
);

router.delete(
  "/:id",
  requireModuleAction("SOURCE_MANAGEMENT", "delete"),
  asyncHandler(async (req, res) => {
    const source = await getScopedSource(req.params.id, req.user);
    if (!source) {
      throw new HttpError(404, "Source not found.");
    }
    await source.deleteOne();

    await createAuditLog({
      organizationId: source.organizationId,
      actorUserId: req.user._id,
      entityType: "SOURCE",
      entityId: source._id.toString(),
      action: "DELETE",
      payload: {}
    });

    res.json({ message: "Source deleted." });
  })
);

export default router;
