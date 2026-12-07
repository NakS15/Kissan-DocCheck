import { z } from "zod";

export const sourceRegionSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
}).refine((region) => region.x + region.width <= 1 && region.y + region.height <= 1);

export const sourceRegionsSchema = z.record(z.string(), sourceRegionSchema);
