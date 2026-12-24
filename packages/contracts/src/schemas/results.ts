import { z } from 'zod';
import type { ResultsDays } from '../results.js';

/** From the address, where everything is text. */
export const resultsQuerySchema = z.strictObject({
  days: z
    .enum(['7', '30', '90'], 'Use 7, 30 or 90')
    .default('30')
    .transform((days) => Number(days) as ResultsDays),
});

/** Microseconds and an id. */
export const surveyRepliesQuerySchema = z.strictObject({
  after: z.string().regex(/^\d{1,16}_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, 'Use the value of "next"').optional(),
});
