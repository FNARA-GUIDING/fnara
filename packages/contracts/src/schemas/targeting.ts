import { z } from 'zod';
import { dateTimeSchema, eventNameSchema, text } from './common.js';
import { elementTargetSchema } from './element.js';
import { traitNameSchema } from './person.js';

const isPattern = (value: string) => {
  try {
    new RegExp(value);
    return true;
  } catch {
    return false;
  }
};

export const pageRuleSchema = z
  .strictObject({
    op: z.enum(['path_is', 'path_starts_with', 'url_contains', 'url_not_contains', 'url_matches', 'has_param']),
    value: text(500),
    join: z.enum(['and', 'or']),
  })
  .refine((r) => !r.op.startsWith('path_') || /^\/[^?#]*$/.test(r.value), {
    path: ['value'],
    message: 'A path starts with / and has no ? or #',
  })
  .refine((r) => r.op !== 'has_param' || /^\s*[^\s=]/.test(r.value), { path: ['value'], message: 'Use name or name=value' })
  .refine((r) => r.op !== 'url_matches' || isPattern(r.value), { path: ['value'], message: 'Not a valid pattern' });

const ruleText = z.string().min(1).max(500);

export const personRuleSchema = z.discriminatedUnion('op', [
  z.strictObject({ trait: traitNameSchema, op: z.enum(['is', 'is_not']), value: z.union([ruleText, z.number(), z.boolean()]) }),
  z.strictObject({ trait: traitNameSchema, op: z.literal('contains'), value: ruleText }),
  z.strictObject({
    trait: traitNameSchema,
    op: z.enum(['greater_than', 'less_than']),
    value: z.union([z.number(), z.iso.date(), dateTimeSchema]),
  }),
  z.strictObject({ trait: traitNameSchema, op: z.enum(['is_set', 'is_not_set']) }),
]);

export const personRulesSchema = z.strictObject({
  match: z.enum(['all', 'any']),
  rules: z.array(personRuleSchema).max(20),
});

export const triggerSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('page_load') }),
  z.strictObject({ type: z.literal('manual') }),
  z.strictObject({ type: z.literal('event'), name: eventNameSchema }),
  z.strictObject({ type: z.literal('click'), element: elementTargetSchema }),
  z.strictObject({ type: z.literal('element'), element: elementTargetSchema }),
]);

export const repeatSchema = z.enum(['once', 'until', 'always']);

export const targetingSchema = z
  .strictObject({
    pages: z.array(pageRuleSchema).max(20),
    people: personRulesSchema,
    trigger: triggerSchema,
    repeat: repeatSchema,
    delaySeconds: z.number().int().min(0).max(600),
    priority: z.number().int().min(0).max(100),
    startsAt: dateTimeSchema.optional(),
    endsAt: dateTimeSchema.optional(),
  })
  .refine((t) => !t.startsAt || !t.endsAt || Date.parse(t.startsAt) < Date.parse(t.endsAt), {
    path: ['endsAt'],
    message: 'The end must be after the start',
  });
