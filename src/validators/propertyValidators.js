import { z } from "zod";

export const exportSchema = z.object({
  format: z.enum(["csv", "json"]).default("csv"),
  jobId: z.string().optional(),
  sourceId: z.string().optional(),
  cityId: z.string().optional(),
  propertyTypeId: z.string().optional(),
  q: z.string().optional()
});

export const bulkDeleteSchema = z.object({
  jobId: z.string().optional(),
  sourceId: z.string().optional(),
  cityId: z.string().optional(),
  propertyTypeId: z.string().optional(),
  duplicateStatus: z.string().optional(),
  q: z.string().optional()
});
