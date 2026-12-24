import { z } from 'zod';
import { frequencyLimitsSchema, languageSchema, themeSchema } from './release.js';

export const publishSchema = z.strictObject({
  itemIds: z
    .array(z.guid().toLowerCase())
    .min(1)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length, 'Name each item once'),
});

export const changeReleaseSettingsSchema = z.strictObject({
  theme: themeSchema.optional(),
  frequency: frequencyLimitsSchema
    .extend({ maxPerDay: z.number().int().min(1).max(1000).optional(), hoursBetween: z.number().int().min(1).max(8760).optional() })
    .optional(),
  languages: z
    .strictObject({ main: languageSchema, others: z.array(languageSchema).max(50) })
    .refine(({ main, others }) => new Set([main, ...others].map(({ code }) => code.toLowerCase())).size === others.length + 1, {
      path: ['others'],
      message: 'Each language can be there once',
    })
    .optional(),
});
