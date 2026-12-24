import { z } from 'zod';
import { blocksSchema } from './blocks.js';
import { dateTimeSchema, hexColorSchema, idSchema, text } from './common.js';
import { updateReactionSchema } from './events.js';
import { guideStageSchema, isStorable, nameSchema, NOT_STORABLE } from './guides.js';

export const saveUpdateLabelSchema = z.strictObject({
  text: z.string().trim().min(1, 'Must not be empty').max(40).refine(isStorable, NOT_STORABLE),
  color: hexColorSchema,
});

/** A draft that is ready to be published. While it is edited: `checkDraft(finishedUpdateSchema, draft)`. */
export const finishedUpdateSchema = z.strictObject({
  title: text(200),
  summary: z.string().max(500),
  blocks: blocksSchema,
  cover: z.strictObject({ assetId: z.guid(), alt: z.string().max(200) }).nullable(),
  labelIds: z
    .array(z.guid().toLowerCase())
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length, 'Use each label once'),
  // Postgres has no year 0.
  publishAt: dateTimeSchema.refine((date) => date >= '1970', 'Use a date after 1970').nullable(),
});

export const updateFiltersSchema = z.strictObject({
  search: z.string().max(200).optional(),
  stage: guideStageSchema.optional(),
  label: z.guid().optional(),
});
export const createUpdateSchema = z.strictObject({ title: nameSchema });

export const updatesPageSlugSchema = z
  .string()
  .min(3)
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single dashes');
export const saveUpdatesPageSettingsSchema = z.strictObject({
  slug: updatesPageSlugSchema,
  title: z.string().trim().min(1, 'Must not be empty').max(120).refine(isStorable, NOT_STORABLE),
  enabled: z.boolean(),
});

export const pageReactionSchema = z.strictObject({ visitorId: idSchema, reaction: updateReactionSchema.nullable() });
