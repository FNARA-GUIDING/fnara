import { z } from 'zod';
import type { FlowType } from '../flows.js';
import type { GuideDraft } from '../guides.js';
import { dateTimeSchema, recordOf } from './common.js';
import {
  announcementContentSchema,
  checklistContentSchema,
  flowTypeSchema,
  hotspotContentSchema,
  resourceCenterContentSchema,
  surveyContentSchema,
  tourContentSchema,
} from './flows.js';
import { targetingSchema } from './targeting.js';

/** Postgres refuses a NUL character. Half an emoji is left when a text is cut at a fixed length; JSON with it is refused too. */
export const isStorable = (value: string) => !value.includes('\0') && !/\p{Surrogate}/u.test(value);
export const NOT_STORABLE = 'Contains a broken character. Remove it and try again';

export const nameSchema = z.string().trim().min(1, 'Must not be empty').max(200).refine(isStorable, NOT_STORABLE);
/** Up to the largest integer of Postgres. */
const revisionSchema = z.number().int().positive().max(2_147_483_647);

export const guideStageSchema = z.enum(['draft', 'published', 'paused', 'archived']);

export const guideFiltersSchema = z.strictObject({
  search: z.string().max(200).optional(),
  type: flowTypeSchema.optional(),
  stage: guideStageSchema.optional(),
  folder: z.union([z.guid(), z.literal('none')], 'Use the id of a folder, or none').optional(),
});

export const createGuideSchema = z.strictObject({ type: flowTypeSchema, name: nameSchema, folderId: z.guid().nullable().optional() });
export const updateGuideSchema = z.strictObject({ name: nameSchema.optional(), folderId: z.guid().nullable().optional() });
export const saveGuideDraftSchema = z.strictObject({ revision: revisionSchema, draft: z.record(z.string(), z.unknown()) });
export const restoreGuideVersionSchema = z.strictObject({ revision: revisionSchema });
export const discardChangesSchema = z.strictObject({ revision: revisionSchema, savedAt: dateTimeSchema.optional() });

const line = (max: number) => z.string().max(max).refine(isStorable, NOT_STORABLE);
export const saveTranslationSchema = z.strictObject({
  // A text in a release has at most 4000 characters.
  lines: recordOf(line(1000), z.strictObject({ text: line(4000), source: line(4000) })),
});
export const saveFolderSchema = z.strictObject({ name: nameSchema });

const body = <C extends z.ZodType>(content: C) => z.strictObject({ targeting: targetingSchema, content });

/** A draft that is ready to be published. While it is edited, use `checkGuideDraft`. */
export const finishedGuideSchemas = {
  tour: body(tourContentSchema),
  checklist: body(checklistContentSchema),
  announcement: body(announcementContentSchema),
  hotspot: body(hotspotContentSchema),
  survey: body(surveyContentSchema),
  resource_center: body(resourceCenterContentSchema),
} satisfies { [T in FlowType]: z.ZodType<GuideDraft<T>> };

export interface DraftProblem {
  path: PropertyKey[];
  message: string;
}

/**
 * What stops a draft from being saved: a wrong shape, an unknown field, too much content, ids that are missing or used
 * twice, or a character that cannot be stored. What is only unfinished passes, and `finishedGuideSchemas` refuses it at publishing.
 */
export const checkGuideDraft = (type: FlowType, draft: unknown): DraftProblem[] => checkDraft(finishedGuideSchemas[type], draft);

/** `finished`: the schema of a draft that can be published. */
export function checkDraft(finished: z.ZodType, draft: unknown): DraftProblem[] {
  const { error } = finished.safeParse(draft);
  const wrong = (error?.issues ?? []).filter((issue) => !isUnfinished(issue));
  return wrong.length > 0 ? wrong.map(({ path, message }) => ({ path, message })) : problemsInside(draft);
}

/** Made by the editor or picked from a list, so never halfway. Saved texts, results and columns of the database refer to them. */
const NEVER_TYPED = new Set<PropertyKey>(['id', 'assetId', 'labelIds', 'publishAt']);

function isUnfinished(issue: z.core.$ZodIssue): boolean {
  if (issue.path.some((part) => NEVER_TYPED.has(part))) return false;
  switch (issue.code) {
    case 'invalid_format':
    case 'custom':
      return true;
    case 'too_small':
      return issue.origin === 'string' || issue.origin === 'array';
    case 'invalid_union':
      return issue.errors.some((branch) => branch.length > 0 && branch.every(isUnfinished));
    default:
      return false;
  }
}

/** Goes as deep as the draft does, so only for one that passed the schema. */
function problemsInside(value: unknown, path: PropertyKey[] = []): DraftProblem[] {
  if (typeof value === 'string') return isStorable(value) ? [] : [{ path, message: NOT_STORABLE }];
  if (typeof value !== 'object' || value === null) return [];
  const problems: DraftProblem[] = [];
  if (Array.isArray(value)) {
    const ids = value.map((entry: { id?: unknown } | null) => entry?.id).filter((id) => id !== undefined);
    if (new Set(ids).size < ids.length) problems.push({ path, message: 'Ids must be unique' });
  }
  for (const [key, child] of Object.entries(value)) problems.push(...problemsInside(child, [...path, Array.isArray(value) ? Number(key) : key]));
  return problems;
}
