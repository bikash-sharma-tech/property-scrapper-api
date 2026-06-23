import { z } from "zod";

export const scraperJobSchema = z.object({
  organizationId: z.string().min(2).optional(),
  stateId: z.string().min(2),
  cityIds: z.array(z.string().min(2)).min(1),
  propertyTypeIds: z.array(z.string().min(2)).min(1),
  propertyCategoryIds: z.array(z.string().min(2)).optional().default([]),
  sourceIds: z.array(z.string().min(2)).min(1)
});
