import { describe, expect, it } from 'vitest';
import type { SdkEvent } from '../index.js';
import { MAX_EVENTS_PER_BATCH, eventBatchEnvelopeSchema, eventBatchSchema, identifyRequestSchema, sdkEventSchema, sdkEventTypeSchema } from './index.js';

const base = { id: '3f1c2a52-7f0e-4c57-9d39-0a4a4c0f7a11', release: 12, at: 1_766_000_000_000 };
const flow = { ...base, flowId: 'welcome-tour' };

const events: SdkEvent[] = [
  { ...flow, type: 'guide_shown' },
  { ...flow, type: 'step_viewed', stepId: 'hello' },
  { ...flow, type: 'guide_completed' },
  { ...flow, type: 'guide_dismissed' },
  { ...flow, type: 'guide_lost', stepId: 'create' },
  { ...flow, type: 'checklist_item_completed', itemId: 'invite' },
  { ...flow, type: 'hotspot_opened', hotspotId: 'filter' },
  { ...flow, type: 'survey_answered', questionId: 'missing', answer: ['more-reports'] },
  { ...flow, type: 'resource_clicked', sectionId: 'links', itemId: 'status' },
  { ...base, type: 'article_viewed', articleId: 'first-project' },
  { ...base, type: 'custom', name: 'project_finished' },
];

const envelope = { projectKey: 'pk_demo', person: { type: 'anonymous', id: 'a1' } };

describe('events', () => {
  it('accepts every type', () => {
    for (const event of events) expect(sdkEventSchema.parse(event)).toEqual(event);
    expect(events.map((e) => e.type)).toEqual(sdkEventTypeSchema.options);
  });

  it.each([
    ['unknown type', { ...flow, type: 'nope' }],
    ['id that is not a UUID', { ...flow, id: '1', type: 'guide_shown' }],
    ['release number the database cannot hold', { ...flow, release: 2 ** 31, type: 'guide_shown' }],
    ['missing release', { ...flow, release: undefined, type: 'guide_shown' }],
    ['missing time', { ...flow, at: undefined, type: 'guide_shown' }],
    ['missing step', { ...flow, type: 'step_viewed' }],
    ['answer that is an object', { ...flow, type: 'survey_answered', questionId: 'nps', answer: { score: 9 } }],
  ])('refuses an event with %s', (_, event) => expect(sdkEventSchema.safeParse(event).success).toBe(false));

  it('drops unknown fields', () => {
    expect(sdkEventSchema.parse({ ...events[0], later: 1 })).toEqual(events[0]);
  });

  it('caps the batch', () => {
    const batch = (n: number) =>
      [eventBatchSchema, eventBatchEnvelopeSchema].map((s) => s.safeParse({ ...envelope, events: Array(n).fill(events[0]) }).success);
    expect(batch(MAX_EVENTS_PER_BATCH)).toEqual([true, true]);
    expect(batch(MAX_EVENTS_PER_BATCH + 1)).toEqual([false, false]);
    expect(batch(0)).toEqual([false, false]);
  });

  it('keeps the good events of a batch with bad ones', () => {
    const answer = { ...flow, type: 'survey_answered', questionId: 'why' };
    const bad = [
      { ...answer, answer: 'x'.repeat(2001) },
      { ...base, type: 'custom', name: ' ' },
      { ...base, type: 'custom', name: 'x'.repeat(101) },
      { ...flow, type: 'nope' },
    ];
    const batch = { ...envelope, events: [...bad, events[0], { ...answer, answer: 'x'.repeat(2000) }] };
    expect(eventBatchSchema.safeParse(batch).success).toBe(false);
    const kept = eventBatchEnvelopeSchema.parse(batch).events.filter((e) => sdkEventSchema.safeParse(e).success);
    expect(kept).toEqual(batch.events.slice(4));
  });

  it('refuses a blank project key or person id', () => {
    const batch = { ...envelope, events: [events[0]] };
    expect(eventBatchEnvelopeSchema.safeParse({ ...batch, projectKey: ' ' }).success).toBe(false);
    expect(eventBatchEnvelopeSchema.safeParse({ ...batch, person: { type: 'known', id: ' ' } }).success).toBe(false);
  });
});

describe('identify', () => {
  const request = { projectKey: 'pk_demo', person: { type: 'known', id: 'u1' } };
  const valid = (extra: object) => identifyRequestSchema.safeParse({ ...request, ...extra }).success;

  it('takes a known person, with or without traits and an anonymous id', () => {
    expect([valid({}), valid({ anonymousId: 'a1', traits: { plan: 'pro', seats: 3, trial: null } })]).toEqual([true, true]);
    expect(valid({ person: { type: 'anonymous', id: 'a1' } })).toBe(false);
  });

  it('caps the traits', () => {
    const traits = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`t${i}`, i]));
    expect([valid({ traits: traits(100) }), valid({ traits: traits(101) }), valid({ traits: { a: 'x'.repeat(1001) } })]).toEqual([true, false, false]);
  });
});
