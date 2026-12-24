import { z } from 'zod';
import { eventNameSchema, idSchema, text } from './common.js';
import { traitsSchema } from './person.js';

export const MAX_EVENTS_PER_BATCH = 50;

// Unknown fields are dropped, not refused: an SDK newer than the API must not lose its events.
const event = { id: z.uuid(), release: z.int32().positive(), at: z.number().int().nonnegative() };
const flowEvent = { ...event, flowId: idSchema };

export const surveyAnswerSchema = z.union([
  z.number().int().min(0).max(10),
  z.string().min(1).max(2000),
  z.array(idSchema).min(1).max(20),
]);

export const guideShownEventSchema = z.object({ ...flowEvent, type: z.literal('guide_shown') });
export const stepViewedEventSchema = z.object({ ...flowEvent, type: z.literal('step_viewed'), stepId: idSchema });
export const guideCompletedEventSchema = z.object({ ...flowEvent, type: z.literal('guide_completed') });
export const guideDismissedEventSchema = z.object({ ...flowEvent, type: z.literal('guide_dismissed'), stepId: idSchema.optional() });
export const guideLostEventSchema = z.object({ ...flowEvent, type: z.literal('guide_lost'), stepId: idSchema });
export const checklistItemCompletedEventSchema = z.object({
  ...flowEvent,
  type: z.literal('checklist_item_completed'),
  itemId: idSchema,
});
export const hotspotOpenedEventSchema = z.object({ ...flowEvent, type: z.literal('hotspot_opened'), hotspotId: idSchema });
export const surveyAnsweredEventSchema = z.object({
  ...flowEvent,
  type: z.literal('survey_answered'),
  questionId: idSchema,
  answer: surveyAnswerSchema,
});
export const resourceClickedEventSchema = z.object({
  ...flowEvent,
  type: z.literal('resource_clicked'),
  sectionId: idSchema,
  itemId: idSchema.optional(),
});
export const articleViewedEventSchema = z.object({ ...event, type: z.literal('article_viewed'), articleId: idSchema });
export const hostEventSchema = z.object({ ...event, type: z.literal('custom'), name: eventNameSchema });

export const sdkEventSchema = z.discriminatedUnion('type', [
  guideShownEventSchema,
  stepViewedEventSchema,
  guideCompletedEventSchema,
  guideDismissedEventSchema,
  guideLostEventSchema,
  checklistItemCompletedEventSchema,
  hotspotOpenedEventSchema,
  surveyAnsweredEventSchema,
  resourceClickedEventSchema,
  articleViewedEventSchema,
  hostEventSchema,
]);

export const sdkEventTypeSchema = z.enum(sdkEventSchema.options.map((o) => o.shape.type.value));

const knownPersonSchema = z.object({
  type: z.literal('known'),
  id: text(200),
  hash: z.string().regex(/^[0-9a-f]{64}$/i, 'Use the HMAC-SHA256 as hex').optional(),
});
export const eventPersonSchema = z.discriminatedUnion('type', [z.object({ type: z.literal('anonymous'), id: idSchema }), knownPersonSchema]);

export const identifyRequestSchema = z.object({
  projectKey: text(100),
  person: knownPersonSchema,
  anonymousId: idSchema.optional(),
  traits: traitsSchema.optional(),
});

const eventsOf = <T extends z.ZodType>(event: T) => z.array(event).min(1).max(MAX_EVENTS_PER_BATCH);

/** For the API: check this first, then each event with `sdkEventSchema`, so one bad event does not lose the others. */
export const eventBatchEnvelopeSchema = z.object({
  projectKey: text(100),
  person: eventPersonSchema,
  events: eventsOf(z.unknown()),
});

/** The whole batch, every event valid. */
export const eventBatchSchema = eventBatchEnvelopeSchema.extend({ events: eventsOf(sdkEventSchema) });

export const articleFeedbackRequestSchema = z.object({ projectKey: text(100), person: eventPersonSchema, articleId: z.guid(), helpful: z.boolean() });

export const updateReactionSchema = z.enum(['love', 'neutral', 'sad']);
export const updateReactionRequestSchema = z.object({
  projectKey: text(100),
  person: eventPersonSchema,
  updateId: z.guid(),
  reaction: updateReactionSchema.nullable(),
});
