import { z } from 'zod';
import { text } from './common.js';
import { guideStageSchema, isStorable, nameSchema, NOT_STORABLE } from './guides.js';
import { articleBlocksSchema } from './release.js';

const collectionTitleSchema = z.string().trim().min(1, 'Must not be empty').max(120).refine(isStorable, NOT_STORABLE);

export const createCollectionSchema = z.strictObject({ title: collectionTitleSchema, parentId: z.guid().nullable().optional() });
export const updateCollectionSchema = z.strictObject({ title: collectionTitleSchema.optional(), parentId: z.guid().nullable().optional() });
export const deleteCollectionSchema = z.strictObject({ articles: z.enum(['keep', 'delete']).optional() });

export const newOrderSchema = z.strictObject({
  ids: z
    .array(z.guid().toLowerCase())
    .max(5000)
    .refine((ids) => new Set(ids).size === ids.length, 'Name each one once'),
});

/** A draft that is ready to be published. While it is edited: `checkDraft(finishedArticleSchema, draft)`. */
export const finishedArticleSchema = z.strictObject({ title: text(200), summary: z.string().max(500), blocks: articleBlocksSchema });

export const articleFiltersSchema = z.strictObject({
  search: z.string().max(200).optional(),
  stage: guideStageSchema.optional(),
  collection: z.union([z.guid(), z.literal('none')], 'Use the id of a collection, or none').optional(),
});
export const createArticleSchema = z.strictObject({ title: nameSchema, collectionId: z.guid().nullable().optional() });
export const updateArticleSchema = z.strictObject({ collectionId: z.guid().nullable() });
