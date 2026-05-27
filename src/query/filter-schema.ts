import { z } from 'zod';
import type { MetricScope } from '../metrics/scope.js';

export const FilterSchema = z.object({
  from: z.string(),
  to: z.string(),
  repos: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v)),
  jiraProjects: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v)),
  team: z.string().optional().nullable(),
  includeBots: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => (typeof v === 'string' ? v === 'true' : v)),
  businessHours: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => (typeof v === 'string' ? v === 'true' : v)),
  boardId: z
    .union([z.string(), z.number()])
    .optional()
    .transform((v) => (typeof v === 'string' ? Number(v) : v)),
});

export function parseFilters(query: Record<string, string | string[] | undefined>): MetricScope {
  const parsed = FilterSchema.parse(query);
  return parsed as MetricScope;
}
