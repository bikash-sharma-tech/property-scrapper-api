import { Source } from "../../models/Source.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { createAuditLog } from "../../utils/audit.js";
import { getMastersPayload } from "../../utils/masters.js";
import { buildPaginatedResponse, buildSortStage, escapeRegex, parsePaginationQuery } from "../../utils/pagination.js";
import { scraperJobSchema } from "../../validators/scraperValidators.js";
import { scraperService } from "./scraper.service.js";

export const getMasters = asyncHandler(async (req, res) => {
  res.json(await getMastersPayload({ organizationId: req.user.organizationId }));
});

export const getAllowedSources = asyncHandler(async (req, res) => {
  const query =
    req.user.role === "super_admin"
      ? { status: "active" }
      : { organizationId: req.user.organizationId, status: "active" };
  res.json(await Source.find(query).lean());
});

export const startSession = asyncHandler(async (req, res) => {
  const payload = scraperJobSchema.parse(req.body);
  const session = await scraperService.startSession(req.user, payload);

  await createAuditLog({
    organizationId: session.organizationId || req.user.organizationId,
    actorUserId: req.user._id,
    entityType: "SCRAPER_SESSION",
    entityId: session._id.toString(),
    action: "CREATE",
    payload
  });

  res.status(201).json(session);
});

export const listSessions = asyncHandler(async (req, res) => {
  const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
    defaultSortBy: "createdAt",
    defaultSortOrder: "desc"
  });

  const filter = {};
  if (q) {
    filter.$or = [
      { status: { $regex: escapeRegex(q), $options: "i" } },
      { errorMessage: { $regex: escapeRegex(q), $options: "i" } },
      { currentSource: { $regex: escapeRegex(q), $options: "i" } }
    ];
  }

  const sort = buildSortStage(
    sortBy,
    sortOrder,
    {
      status: "status",
      totalInserted: "totalInserted",
      totalPropertiesFound: "totalPropertiesFound",
      progressPercentage: "progressPercentage",
      createdAt: "createdAt",
      completedAt: "completedAt"
    },
    { createdAt: -1 }
  );

  const data = await scraperService.listSessions(req.user, {
    page,
    pageSize,
    skip,
    sort,
    filter
  });

  res.json(buildPaginatedResponse(data));
});

export const getSession = asyncHandler(async (req, res) => {
  res.json(await scraperService.getSessionById(req.user, req.params.id));
});

export const getSessionProgress = asyncHandler(async (req, res) => {
  res.json(await scraperService.getSessionProgress(req.user, req.params.id));
});

export const stopSession = asyncHandler(async (req, res) => {
  const session = await scraperService.stopSession(req.user, req.params.id);

  await createAuditLog({
    organizationId: session.organizationId || req.user.organizationId,
    actorUserId: req.user._id,
    entityType: "SCRAPER_SESSION",
    entityId: req.params.id,
    action: "STOP",
    payload: {}
  });

  res.json(session);
});

export const restartSession = asyncHandler(async (req, res) => {
  const session = await scraperService.restartSession(req.user, req.params.id);

  await createAuditLog({
    organizationId: session.organizationId || req.user.organizationId,
    actorUserId: req.user._id,
    entityType: "SCRAPER_SESSION",
    entityId: req.params.id,
    action: "RESTART",
    payload: {
      restartedSessionId: session._id?.toString?.() || session._id
    }
  });

  res.status(201).json(session);
});
