import { z } from 'zod';
import { dateTimeSchema, eventNameSchema } from './common.js';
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

/**
 * True for a repeated group with a repeat or a choice inside, such as `(a+)+` or `(a|b)*`.
 * On a long address such a pattern can take minutes and freeze the page. Stricter than needed, but easy to explain.
 */
function mayRunAway(pattern: string): boolean {
  // Escaped characters and [...] count as one plain character.
  let rest = pattern.replace(/\\.|\[(?:\\.|[^\]\\])*\]/gs, 'x');
  const innermost = /\((?:\?(?:[:=!]|<[=!]|<[^>]*>))?([^()]*)\)([*+]|\{\d+(?:,\d*)?\})?/;
  for (let group = innermost.exec(rest); group; group = innermost.exec(rest)) {
    const [whole, inside = '', repeat = ''] = group;
    if (repeat && /[*+?|{]/.test(inside)) return true;
    // Without its brackets, so the group around it sees what is inside.
    rest = rest.slice(0, group.index) + inside + repeat + rest.slice(group.index + whole.length);
  }
  return false;
}

/** `*`, `+` and `{2,}` count as this many ways to match, so a pattern can have two of them and a few choices. */
const OPEN_REPEAT_WAYS = 100;
const MAX_WAYS = 16 * OPEN_REPEAT_WAYS ** 2;

/**
 * True when a miss takes too long: a browser tries every combination of the repeats, `?` and choices in a pattern.
 * `.*-.*-.*-.*x` takes seconds on an address with many dashes.
 */
function hasTooManyWays(pattern: string): boolean {
  // Escaped characters and [...] count as one plain character, so a dot that is left means any character.
  let rest = pattern.replace(/\\.|\[(?:\\.|[^\]\\])*\]/gs, 'x');
  if (/\.(?:[*+]|\{\d+,\})\??(?:[()]|\(\?:)*\.(?:[*+]|\{\d+,\})/.test(rest)) return true;
  rest = rest.replace(/\(\?(?:[:=!]|<[=!]|<[^>]*>)/g, '(');

  let ways = 1;
  for (const [repeat, from, to] of rest.matchAll(/(?:[*+?]|\{(\d+)(?:,(\d*))?\})\??/g)) {
    if (repeat.startsWith('?')) ways *= 2;
    else if (from === undefined || to === '') ways *= OPEN_REPEAT_WAYS;
    else if (to !== undefined) ways *= Number(to) - Number(from) + 1;
  }
  for (let group = /\(([^()]*)\)/.exec(rest); group; group = /\(([^()]*)\)/.exec(rest)) {
    ways *= group[1]!.split('|').length;
    rest = rest.replace(group[0], '');
  }
  return ways * rest.split('|').length > MAX_WAYS;
}

export const pageRuleSchema = z
  .strictObject({
    op: z.enum(['path_is', 'path_starts_with', 'url_contains', 'url_not_contains', 'url_matches', 'has_param']),
    // Stops at a value that is too long: on a long pattern the checks below take seconds.
    value: z.string().max(500, { abort: true }).regex(/\S/, 'Must not be empty'),
    join: z.enum(['and', 'or']),
  })
  .refine((r) => !r.op.startsWith('path_') || /^\/[^?#]*$/.test(r.value), {
    path: ['value'],
    message: 'A path starts with / and has no ? or #',
  })
  .refine((r) => r.op !== 'has_param' || /^\s*[^\s=]/.test(r.value), { path: ['value'], message: 'Use name or name=value' })
  .refine((r) => r.op !== 'url_matches' || isPattern(r.value), { path: ['value'], message: 'Not a valid pattern' })
  .refine((r) => r.op !== 'url_matches' || !mayRunAway(r.value), {
    path: ['value'],
    message: 'A repeated group cannot contain another repeat or |',
  })
  .refine((r) => r.op !== 'url_matches' || !hasTooManyWays(r.value), {
    path: ['value'],
    message: 'Too many repeats or choices. Use * or + at most twice, not .*.*, and leave out .* at the start and end',
  });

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
