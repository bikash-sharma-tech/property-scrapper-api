import bcrypt from "bcryptjs";
import dayjs from "dayjs";
import express from "express";
import { City } from "../../models/City.js";
import { Feature } from "../../models/Feature.js";
import { Module } from "../../models/Module.js";
import { Organization } from "../../models/Organization.js";
import { OrganizationPlan } from "../../models/OrganizationPlan.js";
import { Plan } from "../../models/Plan.js";
import { Property } from "../../models/Property.js";
import { PropertyType } from "../../models/PropertyType.js";
import { ScraperJob } from "../../models/ScraperJob.js";
import { Source } from "../../models/Source.js";
import { State } from "../../models/State.js";
import { User } from "../../models/User.js";
import { requireRole } from "../../middlewares/authMiddleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { createAuditLog } from "../../utils/audit.js";
import { HttpError } from "../../utils/httpError.js";
import { getMastersPayload } from "../../utils/masters.js";
import { buildPaginatedResponse, buildSortStage, escapeRegex, parsePaginationQuery } from "../../utils/pagination.js";
import {
  organizationSchema,
  masterSchema,
  planSchema
} from "../../validators/adminValidators.js";

const router = express.Router();

const buildMasterConfig = (type, filters = {}) => {
  if (type === "states") {
    return {
      model: State,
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
      searchFields: ["propertyTypeName"],
      sortMap: {
        propertyTypeName: "propertyTypeName",
        status: "status",
        createdAt: "createdAt"
      }
    };
  }

  if (type === "modules") {
    return {
      model: Module,
      searchFields: ["moduleName", "moduleCode"],
      sortMap: { moduleName: "moduleName", moduleCode: "moduleCode", status: "status", createdAt: "createdAt" }
    };
  }

  if (type === "features") {
    return {
      model: Feature,
      searchFields: ["featureName", "featureCode"],
      sortMap: { featureName: "featureName", featureCode: "featureCode", status: "status", createdAt: "createdAt" }
    };
  }

  throw new HttpError(400, "Unsupported master type.");
};

router.use(requireRole("super_admin"));

router.get(
  "/overview",
  asyncHandler(async (_req, res) => {
    const [organizations, users, jobs, properties, plans, sources, organizationPlans] = await Promise.all([
      Organization.find().lean(),
      User.find({ role: { $in: ["org_admin", "org_user"] } }).lean(),
      ScraperJob.find().lean(),
      Property.find().lean(),
      Plan.find().lean(),
      Source.find().lean(),
      OrganizationPlan.find({ status: "active" }).lean()
    ]);

    res.json({
      organizations: {
        total: organizations.length,
        active: organizations.filter((item) => item.status === "active").length,
        inactive: organizations.filter((item) => item.status === "inactive").length
      },
      users: {
        total: users.length,
        active: users.filter((item) => item.status === "active").length,
        inactive: users.filter((item) => item.status === "inactive").length
      },
      jobs: {
        total: jobs.length,
        running: jobs.filter((job) => job.status === "RUNNING").length,
        failed: jobs.filter((job) => job.status === "FAILED").length,
        completed: jobs.filter((job) => job.status === "COMPLETED").length
      },
      properties: {
        total: properties.length,
        duplicates: properties.filter((property) => property.isDuplicate).length
      },
      sources: {
        total: sources.length,
        active: sources.filter((source) => source.status === "active").length
      },
      revenue: {
        monthlyMrr: organizationPlans.reduce((sum, organizationPlan) => {
          const plan = plans.find((entry) => entry._id.toString() === organizationPlan.planId.toString());
          return sum + (plan?.price || 0);
        }, 0)
      },
      systemHealth: {
        api: "healthy",
        queue: jobs.some((job) => job.status === "RUNNING") ? "busy" : "idle",
        storage: "mongodb"
      }
    });
  })
);

router.post(
  "/organizations",
  asyncHandler(async (req, res) => {
    const payload = organizationSchema.parse(req.body);
    if (await User.exists({ email: payload.organizationEmail })) {
      throw new HttpError(409, "Email is already in use.");
    }

    const organization = await Organization.create({
      organizationName: payload.organizationName,
      logo: payload.logo,
      spocName: payload.spocName,
      spocMobile: payload.spocMobile,
      organizationEmail: payload.organizationEmail,
      status: payload.status,
      createdBy: req.user._id,
      updatedBy: req.user._id
    });

    const organizationPlan = await OrganizationPlan.create({
      organizationId: organization._id,
      planId: payload.planId,
      validityStartDate: payload.validityStartDate,
      validityEndDate: payload.validityEndDate,
      status: dayjs(payload.validityEndDate).isBefore(dayjs()) ? "expired" : "active",
      assignedBy: req.user._id
    });

    const user = await User.create({
      organizationId: organization._id,
      organizationPlanId: organizationPlan._id,
      name: payload.spocName,
      email: payload.organizationEmail,
      mobile: payload.spocMobile,
      passwordHash: await bcrypt.hash(payload.password, 10),
      role: "org_admin",
      status: payload.status,
      createdBy: req.user._id
    });

    await createAuditLog({
      organizationId: organization._id,
      actorUserId: req.user._id,
      entityType: "ORGANIZATION",
      entityId: organization._id.toString(),
      action: "CREATE",
      payload
    });

    res.status(201).json({
      organization,
      organizationPlan,
      adminUser: user
    });
  })
);

router.get(
  "/organizations",
  asyncHandler(async (req, res) => {
    const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
      defaultSortBy: "createdAt",
      defaultSortOrder: "desc"
    });
    const query = q
      ? {
          $or: [
            { organizationName: { $regex: escapeRegex(q), $options: "i" } },
            { organizationEmail: { $regex: escapeRegex(q), $options: "i" } },
            { spocName: { $regex: escapeRegex(q), $options: "i" } },
            { spocMobile: { $regex: escapeRegex(q), $options: "i" } }
          ]
        }
      : {};
    const sort = buildSortStage(
      sortBy,
      sortOrder,
      {
        organizationName: "organizationName",
        organizationEmail: "organizationEmail",
        spocName: "spocName",
        status: "status",
        createdAt: "createdAt"
      },
      { createdAt: -1 }
    );

    const [organizations, total] = await Promise.all([
      Organization.find(query).sort(sort).skip(skip).limit(pageSize).lean(),
      Organization.countDocuments(query)
    ]);
    const organizationIds = organizations.map((item) => item._id);
    const [organizationPlans, users, sources, jobs, properties, plans] = await Promise.all([
      OrganizationPlan.find({ organizationId: { $in: organizationIds } }).lean(),
      User.find({ organizationId: { $in: organizationIds } }).lean(),
      Source.find({ organizationId: { $in: organizationIds } }).lean(),
      ScraperJob.find({ organizationId: { $in: organizationIds } }).lean(),
      Property.find({ organizationId: { $in: organizationIds } }).lean(),
      Plan.find().lean()
    ]);

    const records = organizations.map((organization) => {
        const organizationPlan = organizationPlans
          .filter((item) => item.organizationId.toString() === organization._id.toString())
          .sort((a, b) => new Date(b.validityEndDate) - new Date(a.validityEndDate))[0];
        const plan = organizationPlan
          ? plans.find((item) => item._id.toString() === organizationPlan.planId.toString())
          : null;

        return {
          ...organization,
          plan,
          organizationPlan,
          totalUsers: users.filter((item) => item.organizationId?.toString() === organization._id.toString()).length,
          totalSources: sources.filter((item) => item.organizationId?.toString() === organization._id.toString()).length,
          totalJobs: jobs.filter((item) => item.organizationId?.toString() === organization._id.toString()).length,
          totalPropertiesScrapped: properties.filter(
            (item) => item.organizationId?.toString() === organization._id.toString()
          ).length
        };
      });

    res.json(buildPaginatedResponse({ records, total, page, pageSize }));
  })
);

router.put(
  "/organizations/:id",
  asyncHandler(async (req, res) => {
    const payload = organizationSchema.partial().parse(req.body);
    const organization = await Organization.findById(req.params.id);
    if (!organization) {
      throw new HttpError(404, "Organization not found.");
    }

    Object.assign(organization, {
      organizationName: payload.organizationName ?? organization.organizationName,
      logo: payload.logo ?? organization.logo,
      spocName: payload.spocName ?? organization.spocName,
      spocMobile: payload.spocMobile ?? organization.spocMobile,
      organizationEmail: payload.organizationEmail ?? organization.organizationEmail,
      status: payload.status ?? organization.status,
      updatedBy: req.user._id
    });
    await organization.save();

    const orgAdmin = await User.findOne({ organizationId: organization._id, role: "org_admin" });
    if (orgAdmin) {
      orgAdmin.name = payload.spocName ?? orgAdmin.name;
      orgAdmin.email = payload.organizationEmail ?? orgAdmin.email;
      orgAdmin.mobile = payload.spocMobile ?? orgAdmin.mobile;
      orgAdmin.status = payload.status ?? orgAdmin.status;
      if (payload.password) {
        orgAdmin.passwordHash = await bcrypt.hash(payload.password, 10);
      }
      await orgAdmin.save();
    }

    if (payload.planId || payload.validityStartDate || payload.validityEndDate) {
      const currentPlan = await OrganizationPlan.findOne({ organizationId: organization._id })
        .sort({ createdAt: -1 });
      if (currentPlan) {
        currentPlan.planId = payload.planId ?? currentPlan.planId;
        currentPlan.validityStartDate = payload.validityStartDate ?? currentPlan.validityStartDate;
        currentPlan.validityEndDate = payload.validityEndDate ?? currentPlan.validityEndDate;
        currentPlan.status = payload.status === "inactive"
          ? "inactive"
          : dayjs(currentPlan.validityEndDate).isBefore(dayjs())
            ? "expired"
            : "active";
        await currentPlan.save();
      }
    }

    await createAuditLog({
      organizationId: organization._id,
      actorUserId: req.user._id,
      entityType: "ORGANIZATION",
      entityId: organization._id.toString(),
      action: "UPDATE",
      payload
    });

    res.json(organization);
  })
);

router.patch(
  "/organizations/:id/status",
  asyncHandler(async (req, res) => {
    const organization = await Organization.findById(req.params.id);
    if (!organization) {
      throw new HttpError(404, "Organization not found.");
    }

    organization.status = req.body?.status || organization.status;
    organization.updatedBy = req.user._id;
    await organization.save();
    await User.updateMany({ organizationId: organization._id }, { $set: { status: organization.status } });

    await createAuditLog({
      organizationId: organization._id,
      actorUserId: req.user._id,
      entityType: "ORGANIZATION",
      entityId: organization._id.toString(),
      action: "STATUS_CHANGE",
      payload: { status: organization.status }
    });

    res.json(organization);
  })
);

router.get(
  "/plans",
  asyncHandler(async (req, res) => {
    const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
      defaultSortBy: "createdAt",
      defaultSortOrder: "desc"
    });
    const query = q
      ? {
          $or: [
            { planName: { $regex: escapeRegex(q), $options: "i" } },
            { planCode: { $regex: escapeRegex(q), $options: "i" } }
          ]
        }
      : {};
    const sort = buildSortStage(
      sortBy,
      sortOrder,
      {
        planName: "planName",
        planCode: "planCode",
        price: "price",
        status: "status",
        createdAt: "createdAt"
      },
      { createdAt: -1 }
    );

    const [records, total] = await Promise.all([
      Plan.find(query).sort(sort).skip(skip).limit(pageSize).lean(),
      Plan.countDocuments(query)
    ]);

    res.json(buildPaginatedResponse({ records, total, page, pageSize }));
  })
);

router.post(
  "/plans",
  asyncHandler(async (req, res) => {
    const payload = planSchema.parse(req.body);
    const plan = await Plan.create(payload);
    res.status(201).json(plan);
  })
);

router.put(
  "/plans/:id",
  asyncHandler(async (req, res) => {
    const payload = planSchema.partial().parse(req.body);
    const plan = await Plan.findById(req.params.id);
    if (!plan) {
      throw new HttpError(404, "Plan not found.");
    }
    Object.assign(plan, payload);
    await plan.save();
    res.json(plan);
  })
);

router.delete(
  "/plans/:id",
  asyncHandler(async (req, res) => {
    const removed = await Plan.findByIdAndDelete(req.params.id);
    if (!removed) {
      throw new HttpError(404, "Plan not found.");
    }
    res.json(removed);
  })
);

router.get(
  "/sources",
  asyncHandler(async (req, res) => {
    const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
      defaultSortBy: "createdAt",
      defaultSortOrder: "desc"
    });
    const query = q
      ? {
          $or: [
            { sourceName: { $regex: escapeRegex(q), $options: "i" } },
            { rootUrl: { $regex: escapeRegex(q), $options: "i" } }
          ]
        }
      : {};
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
      Source.find(query)
        .populate("organizationId", "organizationName")
        .sort(sort)
        .skip(skip)
        .limit(pageSize)
        .lean(),
      Source.countDocuments(query)
    ]);

    res.json(buildPaginatedResponse({ records, total, page, pageSize }));
  })
);

router.get("/masters", asyncHandler(async (_req, res) => res.json(await getMastersPayload())));

router.get(
  "/masters/:type",
  asyncHandler(async (req, res) => {
    const { model, searchFields, sortMap, query: scopedQuery = {} } = buildMasterConfig(req.params.type, {
      stateId: req.query.stateId
    });
    const { page, pageSize, skip, sortBy, sortOrder, q } = parsePaginationQuery(req.query, {
      defaultSortBy: Object.keys(sortMap)[0],
      defaultSortOrder: "asc"
    });
    const query = q
      ? {
          ...scopedQuery,
          $or: searchFields.map((field) => ({
            [field]: { $regex: escapeRegex(q), $options: "i" }
          }))
        }
      : scopedQuery;

    const [records, total] = await Promise.all([
      model.find(query).sort(buildSortStage(sortBy, sortOrder, sortMap, { [sortMap[Object.keys(sortMap)[0]]]: 1 })).skip(skip).limit(pageSize).lean(),
      model.countDocuments(query)
    ]);

    res.json(buildPaginatedResponse({ records, total, page, pageSize }));
  })
);

router.post(
  "/masters",
  asyncHandler(async (req, res) => {
    const payload = masterSchema.parse(req.body);

    if (payload.type === "propertyType") {
      const item = await PropertyType.create({
        organizationId: null,
        propertyTypeName: payload.name,
        isDefault: true,
        status: payload.status,
        createdBy: req.user._id
      });
      return res.status(201).json(item);
    }
    throw new HttpError(400, "Only property types can be created from masters.");
  })
);

router.delete(
  "/masters/:type/:id",
  asyncHandler(async (req, res) => {
    if (req.params.type !== "propertyType") {
      throw new HttpError(400, "Only property types can be deleted from masters.");
    }
    const model = PropertyType;
    const item = await model.findById(req.params.id);
    if (!item) {
      throw new HttpError(404, "Master record not found.");
    }
    await item.deleteOne();
    res.json({ message: "Master deleted." });
  })
);

export default router;
