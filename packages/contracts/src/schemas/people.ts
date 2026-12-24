import { z } from 'zod';
import { httpUrlSchema } from './common.js';
import { personRulesSchema } from './targeting.js';

export const peopleTabSchema = z.enum(['all', 'new', 'active', 'inactive']);

export const peopleFiltersSchema = z.strictObject({
  search: z.string().max(200).optional(),
  tab: peopleTabSchema.optional(),
  rules: personRulesSchema.optional(),
});
export const peopleQuerySchema = peopleFiltersSchema.extend({ page: z.number().int().min(1).max(1_000_000).optional() });
export const personCheckQuerySchema = z.strictObject({ url: httpUrlSchema.optional() });
