import { z } from 'zod';
import { text } from './common.js';

const value = text(1000);

export const selectorSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.enum(['css', 'text', 'testid']), value }),
  z.strictObject({ kind: z.literal('role'), value, name: value.optional() }),
]);

export const elementGradeSchema = z.enum(['stable', 'usable', 'fragile', 'missing']);

export const elementTargetSchema = z.strictObject({
  selectors: z.array(selectorSchema).min(1).max(10),
  grade: elementGradeSchema,
});
