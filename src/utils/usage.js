import dayjs from "dayjs";
import { Organization } from "../models/Organization.js";
import { OrganizationPlan } from "../models/OrganizationPlan.js";
import { Plan } from "../models/Plan.js";
import { Source } from "../models/Source.js";
import { UsageLog } from "../models/UsageLog.js";
import { HttpError } from "./httpError.js";

export const getPlanById = async (planId) => Plan.findById(planId).lean();

export const getActiveOrganizationPlan = async (organizationId) => {
  const organizationPlan = await OrganizationPlan.findOne({
    organizationId,
    status: { $in: ["active", "expired"] }
  })
    .sort({ validityEndDate: -1 })
    .lean();

  if (!organizationPlan) {
    return null;
  }

  return organizationPlan;
};

export const getOrganizationUsageSnapshot = async (organizationId) => {
  const today = dayjs().format("YYYY-MM-DD");
  const month = dayjs().format("YYYY-MM");
  const logs = await UsageLog.find({ organizationId }).lean();

  const daily = logs
    .filter((log) => dayjs(log.date).format("YYYY-MM-DD") === today)
    .reduce(
      (acc, log) => {
        acc.jobsUsed += log.jobsUsed;
        acc.recordsCollected += log.recordsCollected;
        acc.exportsUsed += log.exportsUsed;
        acc.apiCallsUsed += log.apiCallsUsed;
        return acc;
      },
      { jobsUsed: 0, recordsCollected: 0, exportsUsed: 0, apiCallsUsed: 0 }
    );

  const monthly = logs
    .filter((log) => dayjs(log.date).format("YYYY-MM") === month)
    .reduce(
      (acc, log) => {
        acc.jobsUsed += log.jobsUsed;
        acc.recordsCollected += log.recordsCollected;
        acc.exportsUsed += log.exportsUsed;
        acc.apiCallsUsed += log.apiCallsUsed;
        return acc;
      },
      { jobsUsed: 0, recordsCollected: 0, exportsUsed: 0, apiCallsUsed: 0 }
    );

  return { daily, monthly };
};

export const assertUserCanStartJob = async (user) => {
  if (user.role === "super_admin") {
    return { plan: null, usage: null, organizationPlan: null };
  }

  const organization = await Organization.findById(user.organizationId).lean();
  if (!organization || organization.status !== "active") {
    throw new HttpError(403, "Organization is inactive.");
  }

  const organizationPlan = await getActiveOrganizationPlan(user.organizationId);
  if (!organizationPlan) {
    throw new HttpError(400, "Assigned organization plan not found.");
  }

  const plan = await getPlanById(organizationPlan.planId);
  if (!plan) {
    throw new HttpError(400, "Assigned plan not found.");
  }

  if (dayjs(organizationPlan.validityEndDate).isBefore(dayjs())) {
    await OrganizationPlan.updateOne({ _id: organizationPlan._id }, { $set: { status: "expired" } });
    throw new HttpError(403, "Organization plan validity has expired.");
  }

  const usage = await getOrganizationUsageSnapshot(user.organizationId);
  if (usage.daily.jobsUsed >= plan.dailyJobLimit) {
    throw new HttpError(403, "Daily job limit exceeded for this plan.");
  }
  if (usage.monthly.jobsUsed >= plan.monthlyJobLimit) {
    throw new HttpError(403, "Monthly job limit exceeded for this plan.");
  }
  if (usage.monthly.recordsCollected >= plan.monthlyRecordLimit) {
    throw new HttpError(403, "Monthly record limit exceeded for this plan.");
  }

  return { plan, usage, organizationPlan };
};

export const assertUserCanExport = async (user) => {
  if (user.role === "super_admin") {
    return;
  }

  const organizationPlan = await getActiveOrganizationPlan(user.organizationId);
  const plan = organizationPlan ? await getPlanById(organizationPlan.planId) : null;
  if (!plan?.csvExportAllowed) {
    throw new HttpError(403, "Export is not allowed for the assigned plan.");
  }
};

export const assertOrganizationCanAddSource = async (organizationId) => {
  const organizationPlan = await getActiveOrganizationPlan(organizationId);
  if (!organizationPlan) {
    throw new HttpError(400, "No active plan found for this organization.");
  }

  const plan = await getPlanById(organizationPlan.planId);
  if (!plan) {
    throw new HttpError(400, "Assigned plan not found.");
  }

  const existingSources = await Source.countDocuments({ organizationId });
  if (existingSources >= plan.maxSourceWebsites) {
    throw new HttpError(403, "Maximum source website limit reached for this plan.");
  }

  return plan;
};

export const recordUsage = async ({ organizationId, userId }, payload) => {
  if (!organizationId || !userId) {
    return;
  }

  await UsageLog.create({
    organizationId,
    userId,
    date: new Date().toISOString(),
    jobsUsed: payload.jobsUsed || 0,
    recordsCollected: payload.recordsCollected || 0,
    exportsUsed: payload.exportsUsed || 0,
    apiCallsUsed: payload.apiCallsUsed || 0
  });
};
