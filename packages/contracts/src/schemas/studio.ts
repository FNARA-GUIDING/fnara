import { z } from 'zod';
import { httpUrlSchema, idSchema, text } from './common.js';
import { elementTargetSchema } from './element.js';

export const studioSlotSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('trigger') }),
  z.strictObject({ kind: z.literal('step'), stepId: idSchema, field: z.enum(['element', 'reveal', 'skipWhen']) }),
  z.strictObject({ kind: z.literal('hotspot'), hotspotId: idSchema }),
  z.strictObject({ kind: z.literal('item'), itemId: idSchema }),
]);

export const newStudioLinkSchema = z.strictObject({ pageUrl: httpUrlSchema, slot: studioSlotSchema });

// Unknown fields are dropped on /sdk, as for events. A token is only limited in length, so that every wrong one gets the same answer.
const secret = z.string().max(200);
export const startStudioSchema = z.object({ projectKey: text(100), token: secret });
export const studioSessionRequestSchema = z.object({ projectKey: text(100), session: secret });

export const studioElementSchema = z.strictObject({
  selectors: elementTargetSchema.shape.selectors,
  grade: elementTargetSchema.shape.grade.exclude(['missing']),
});

export const setStudioElementSchema = studioSessionRequestSchema.extend({ element: studioElementSchema });
