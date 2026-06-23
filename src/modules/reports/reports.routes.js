import express from "express";
import { Organization } from "../../models/Organization.js";
import { OrganizationPlan } from "../../models/OrganizationPlan.js";
import { Plan } from "../../models/Plan.js";
import { Property } from "../../models/Property.js";
import { ScraperJob } from "../../models/ScraperJob.js";
import { Source } from "../../models/Source.js";
import { UsageLog } from "../../models/UsageLog.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { getActiveOrganizationPlan, getOrganizationUsageSnapshot, getPlanById } from "../../utils/usage.js";

const router = express.Router();

const scopedProperties = async (user) =>
  Property.find(user.role === "super_admin" ? {} : { organizationId: user.organizationId })
    .populate("cityId", "cityName")
    .populate("sourceId", "sourceName")
    .populate("propertyTypeId", "propertyTypeName")
    .lean();

const countBy = (items, key) =>
  Object.entries(
    items.reduce((acc, item) => {
      const rawValue = item[key];
      const value =
        typeof rawValue === "object" && rawValue !== null
          ? rawValue.cityName || rawValue.sourceName || rawValue.propertyTypeName || "Unknown"
          : rawValue || "Unknown";
      acc[value] = (acc[value] || 0) + 1;
      return acc;
    }, {})
  ).map(([name, value]) => ({ name, value }));

router.get(
  "/dashboard",
  asyncHandler(async (req, res) => {
    const [properties, jobs] = await Promise.all([
      scopedProperties(req.user),
      ScraperJob.find(req.user.role === "super_admin" ? {} : { organizationId: req.user.organizationId }).lean()
    ]);

    if (req.user.role === "super_admin") {
      const [organizations, organizationPlans, plans] = await Promise.all([
        Organization.find().lean(),
        OrganizationPlan.find().lean(),
        Plan.find().lean()
      ]);

      const organizationsWithPlans = organizations.map((organization) => {
        const organizationPlan = organizationPlans
          .filter((item) => item.organizationId.toString() === organization._id.toString())
          .sort((a, b) => new Date(b.validityEndDate) - new Date(a.validityEndDate))[0];
        const plan = organizationPlan
          ? plans.find((item) => item._id.toString() === organizationPlan.planId.toString())
          : null;
        return { organization, organizationPlan, plan };
      });

      return res.json({
        kpis: {
          totalOrganizations: organizations.length,
          activeOrganizations: organizations.filter((item) => item.status === "active").length,
          totalProperties: properties.length,
          activeJobs: jobs.filter((job) => job.status === "RUNNING").length,
          completedJobs: jobs.filter((job) => job.status === "COMPLETED").length,
          failedJobs: jobs.filter((job) => job.status === "FAILED").length
        },
        plan: null,
        charts: {
          byCity: countBy(properties, "cityId"),
          bySource: countBy(properties, "sourceId"),
          byPropertyType: countBy(properties, "propertyTypeId"),
          byOrganization: organizationsWithPlans.map((item) => ({
            name: item.organization.organizationName,
            value: item.plan?.price || 0
          }))
        }
      });
    }

    const [usage, organizationPlan, sourceCount] = await Promise.all([
      getOrganizationUsageSnapshot(req.user.organizationId),
      getActiveOrganizationPlan(req.user.organizationId),
      Source.countDocuments({ organizationId: req.user.organizationId })
    ]);
    const plan = organizationPlan ? await getPlanById(organizationPlan.planId) : null;

    res.json({
      kpis: {
        totalProperties: properties.length,
        propertiesScrappedToday: properties.filter((item) => {
          const date = new Date(item.scrapedAt);
          const today = new Date();
          return date.toDateString() === today.toDateString();
        }).length,
        totalJobs: jobs.length,
        runningJobs: jobs.filter((job) => job.status === "RUNNING").length,
        completedJobs: jobs.filter((job) => job.status === "COMPLETED").length,
        failedJobs: jobs.filter((job) => job.status === "FAILED").length,
        dailyJobsUsed: usage.daily.jobsUsed,
        monthlyRecordsUsed: usage.monthly.recordsCollected,
        monthlyJobsUsed: usage.monthly.jobsUsed
      },
      plan: {
        name: plan?.planName || "N/A",
        dailyJobLimit: plan?.dailyJobLimit || 0,
        monthlyJobLimit: plan?.monthlyJobLimit || 0,
        monthlyRecordLimit: plan?.monthlyRecordLimit || 0,
        csvExportAllowed: plan?.csvExportAllowed || false,
        remainingSourceLimit: Math.max(0, (plan?.maxSourceWebsites || 0) - sourceCount)
      },
      charts: {
        byCity: countBy(properties, "cityId"),
        bySource: countBy(properties, "sourceId"),
        byPropertyType: countBy(properties, "propertyTypeId"),
        jobStatus: [
          { name: "Running", value: jobs.filter((job) => job.status === "RUNNING").length },
          { name: "Completed", value: jobs.filter((job) => job.status === "COMPLETED").length },
          { name: "Failed", value: jobs.filter((job) => job.status === "FAILED").length }
        ]
      }
    });
  })
);

router.get(
  "/usage",
  asyncHandler(async (req, res) => {
    const data = await UsageLog.find(
      req.user.role === "super_admin" ? {} : { organizationId: req.user.organizationId }
    ).lean();
    res.json(data);
  })
);

router.get("/city-wise", asyncHandler(async (req, res) => res.json(countBy(await scopedProperties(req.user), "cityId"))));
router.get("/source-wise", asyncHandler(async (req, res) => res.json(countBy(await scopedProperties(req.user), "sourceId"))));
router.get(
  "/property-type-wise",
  asyncHandler(async (req, res) => res.json(countBy(await scopedProperties(req.user), "propertyTypeId")))
);

export default router;
