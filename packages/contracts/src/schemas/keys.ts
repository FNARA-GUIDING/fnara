import { z } from 'zod';

export const newProjectKeySchema = z.object({
  kind: z.enum(['public', 'signing']),
  keepOldForDays: z.number().int().min(0).max(90),
});
