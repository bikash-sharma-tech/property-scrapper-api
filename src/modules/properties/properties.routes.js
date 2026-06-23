import express from "express";
import { Property } from "../../models/Property.js";
import { requireModuleAction } from "../../middlewares/permissionMiddleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { toCsv } from "../../utils/csv.js";
import { HttpError } from "../../utils/httpError.js";
import { buildPaginatedResponse, buildSortStage, escapeRegex, parsePaginationQuery } from "../../utils/pagination.js";
import { assertUserCanExport, recordUsage } from "../../utils/usage.js";
import { bulkDeleteSchema, exportSchema } from "../../validators/propertyValidators.js";

const router = express.Router();

const stringifyId = (value) => (value ? `${value}` : "");

const buildPropertyQuery = (req, filters = {}) => {
  const query = {};
  if (req.user.role !== "super_admin") {
    query.organizationId = req.user.organizationId;
  }
  if (filters.cityId) query.cityId = filters.cityId;
  if (filters.sourceId) query.sourceId = filters.sourceId;
  if (filters.propertyTypeId) query.propertyTypeId = filters.propertyTypeId;
  if (filters.jobId) query.jobId = filters.jobId;
  if (filters.duplicateStatus) query.duplicateStatus = filters.duplicateStatus;
  if (filters.q) {
    query.$or = [
      { title: { $regex: escapeRegex(filters.q), $options: "i" } },
      { locality: { $regex: escapeRegex(filters.q), $options: "i" } },
      { location: { $regex: escapeRegex(filters.q), $options: "i" } },
      { address: { $regex: escapeRegex(filters.q), $options: "i" } },
      { sourceName: { $regex: escapeRegex(filters.q), $options: "i" } }
    ];
  }

  return query;
};

const mapPropertyExportRow = (record) => ({
  id: stringifyId(record._id),
  jobId: stringifyId(record.jobId),
  stateId: stringifyId(record.stateId?._id || record.stateId),
  cityId: stringifyId(record.cityId?._id || record.cityId),
  propertyTypeId: stringifyId(record.propertyTypeId?._id || record.propertyTypeId),
  sourceId: stringifyId(record.sourceId?._id || record.sourceId),
  title: record.title,
  price: record.price,
  priceText: record.priceText,
  state: record.stateId?.stateName || "",
  city: record.cityId?.cityName || "",
  propertyType: record.propertyTypeId?.propertyTypeName || "",
  categoryId: stringifyId(record.propertyCategoryId),
  listingType: record.listingType || "",
  location: record.location,
  locality: record.locality,
  address: record.address,
  area: record.area,
  areaValue: record.areaValue,
  areaUnit: record.areaUnit,
  bedrooms: record.bedrooms,
  bathrooms: record.bathrooms,
  balconies: record.balconies,
  furnishing: record.furnishing,
  ownership: record.ownership,
  facing: record.facing,
  floor: record.floor,
  sellerName: record.sellerName,
  sellerType: record.sellerType,
  sourceName: record.sourceName,
  sourceRootUrl: record.sourceRootUrl,
  sourceUrl: record.sourceUrl,
  duplicateStatus: record.duplicateStatus,
  isDuplicate: record.isDuplicate,
  aiSummary: record.aiSummary,
  aiScore: record.aiScore,
  aiTags: record.aiTags || [],
  amenities: record.amenities || [],
  images: record.images || [],
  description: record.description,
  shortDescription: record.shortDescription,
  normalizedData: record.normalizedData || {},
  rawData: record.rawData || {},
  rawText: record.rawText || "",
  propertyHash: record.propertyHash,
  scrapedAt: record.scrapedAt,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt
});

router.get(
  "/",
  requireModuleAction("PROPERTY_REPORTS", "view"),
  asyncHandler(async (req, res) => {
    const {
      cityId,
      sourceId,
      propertyTypeId,
      jobId,
      duplicateStatus
    } = req.query;
    const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
      defaultSortBy: "scrapedAt",
      defaultSortOrder: "desc"
    });
    const query = buildPropertyQuery(req, {
      cityId,
      sourceId,
      propertyTypeId,
      jobId,
      duplicateStatus,
      q
    });

    const sort = buildSortStage(
      sortBy,
      sortOrder,
      {
        title: "title",
        price: "price",
        locality: "locality",
        sourceName: "sourceName",
        isDuplicate: "isDuplicate",
        aiScore: "aiScore",
        scrapedAt: "scrapedAt",
        createdAt: "createdAt"
      },
      { scrapedAt: -1 }
    );

    const [records, total] = await Promise.all([
      Property.find(query)
        .populate("stateId", "stateName")
        .populate("cityId", "cityName")
        .populate("propertyTypeId", "propertyTypeName")
        .populate("sourceId", "sourceName rootUrl")
        .sort(sort)
        .skip(skip)
        .limit(pageSize)
        .lean(),
      Property.countDocuments(query)
    ]);

    res.json(buildPaginatedResponse({ records, total, page, pageSize }));
  })
);

router.delete(
  "/",
  requireModuleAction("PROPERTY_REPORTS", "delete"),
  asyncHandler(async (req, res) => {
    const filters = bulkDeleteSchema.parse(req.query);
    const query = buildPropertyQuery(req, filters);
    const result = await Property.deleteMany(query);
    res.json({
      deletedCount: result.deletedCount || 0
    });
  })
);

router.get(
  "/:id",
  requireModuleAction("PROPERTY_REPORTS", "view"),
  asyncHandler(async (req, res) => {
    const property = await Property.findById(req.params.id)
      .populate("stateId", "stateName")
      .populate("cityId", "cityName")
      .populate("propertyTypeId", "propertyTypeName")
      .populate("sourceId", "sourceName rootUrl")
      .lean();
    if (!property) {
      throw new HttpError(404, "Property not found.");
    }
    res.json(property);
  })
);

router.delete(
  "/:id",
  requireModuleAction("PROPERTY_REPORTS", "delete"),
  asyncHandler(async (req, res) => {
    const removed = await Property.findByIdAndDelete(req.params.id);
    if (!removed) {
      throw new HttpError(404, "Property not found.");
    }
    res.json(removed);
  })
);

router.post(
  "/export",
  requireModuleAction("EXPORT", "export"),
  asyncHandler(async (req, res) => {
    const payload = exportSchema.parse(req.body);
    await assertUserCanExport(req.user);

    const query = buildPropertyQuery(req, payload);
    const records = await Property.find(query)
      .populate("stateId", "stateName")
      .populate("cityId", "cityName")
      .populate("propertyTypeId", "propertyTypeName")
      .populate("sourceId", "sourceName rootUrl")
      .lean();
    const exportRows = records.map(mapPropertyExportRow);

    await recordUsage(
      { organizationId: req.user.organizationId, userId: req.user._id },
      { exportsUsed: 1 }
    );

    if (payload.format === "json") {
      return res.json({ format: "json", records: exportRows });
    }

    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=properties.csv");
    res.send(toCsv(exportRows));
  })
);

export default router;
