import { z } from 'zod';
import type { FlowType } from '../flows.js';
import type { GuideDraft } from '../guides.js';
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
const isStorable = (value: string) => !value.includes('\0') && !/\p{Surrogate}/u.test(value);
const NOT_STORABLE = 'Contains a broken character. Remove it and try again';

const nameSchema = z.string().trim().min(1, 'Must not be empty').max(200).refine(isStorable, NOT_STORABLE);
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
export function checkGuideDraft(type: FlowType, draft: unknown): DraftProblem[] {
  const { error } = finishedGuideSchemas[type].safeParse(draft);
  const wrong = (error?.issues ?? []).filter((issue) => !isUnfinished(issue));
  return wrong.length > 0 ? wrong.map(({ path, message }) => ({ path, message })) : problemsInside(draft);
}

function isUnfinished(issue: z.core.$ZodIssue): boolean {
  // Ids are made by the editor, never typed. Saved texts and results refer to them.
  if (issue.path.at(-1) === 'id') return false;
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
