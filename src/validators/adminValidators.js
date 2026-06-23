import { z } from "zod";
import { isZillowSearchResultsUrl, isZillowSource } from "../utils/sourceConfig.js";

export const organizationSchema = z.object({
  organizationName: z.string().min(2),
  logo: z.string().optional().default(""),
  spocName: z.string().min(2),
  spocMobile: z.string().min(10),
  organizationEmail: z.string().email(),
  password: z.string().min(8),
  planId: z.string().min(1),
  validityStartDate: z.string(),
  validityEndDate: z.string(),
  status: z.enum(["active", "inactive"]).default("active")
});

export const workspaceUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  mobile: z.string().min(10),
  role: z.enum(["org_admin", "org_user"]).default("org_user"),
  status: z.enum(["active", "inactive"]).default("active"),
  password: z.string().min(8),
  permissions: z
    .array(
      z.object({
        moduleCode: z.string().min(2),
        actions: z.array(z.string().min(2)).default([])
      })
    )
    .default([])
});

export const planSchema = z.object({
  planName: z.string().min(2),
  planCode: z.string().min(2),
  price: z.number().nonnegative(),
  validityDays: z.number().positive(),
  maxSubUsers: z.number().positive(),
  dailyJobLimit: z.number().nonnegative(),
  monthlyJobLimit: z.number().nonnegative(),
  monthlyRecordLimit: z.number().nonnegative(),
  csvExportAllowed: z.boolean(),
  aiNormalizationAllowed: z.boolean(),
  maxSourceWebsites: z.number().positive(),
  status: z.enum(["active", "inactive"])
});

export const sourceSchema = z.object({
  sourceName: z.string().min(2),
  rootUrl: z.string().url(),
  status: z.enum(["active", "inactive"]).default("active")
}).superRefine((value, context) => {
  if (isZillowSource(value.rootUrl) && !isZillowSearchResultsUrl(value.rootUrl)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["rootUrl"],
      message: "Zillow sources must use a Zillow search-results URL that includes searchQueryState."
    });
  }
});

export const masterSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("propertyType"),
    name: z.string().min(2),
    status: z.enum(["active", "inactive"]).default("active")
  })
]);
