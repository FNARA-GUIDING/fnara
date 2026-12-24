import { describe, expect, it } from 'vitest';
import { resultsQuerySchema, surveyRepliesQuerySchema, textAt } from './index.js';

describe('the period of results', () => {
  it('is 30 days unless asked otherwise', () => {
    expect(resultsQuerySchema.parse({})).toEqual({ days: 30 });
    expect(resultsQuerySchema.parse({ days: '7' })).toEqual({ days: 7 });
  });

  it.each(['0', '365', '7.0', 'all', ''])('refuses %j', (days) => {
    expect(resultsQuerySchema.safeParse({ days }).success).toBe(false);
  });
});

it('a page of replies takes only the end of the page before', () => {
  const id = '00000000-0000-0000-0000-00000000000a';
  expect(surveyRepliesQuerySchema.parse({ after: `1766570000000000_${id}` })).toEqual({ after: `1766570000000000_${id}` });
  for (const after of ['', id, `-1_${id}`, `1_${id}'`]) expect(surveyRepliesQuerySchema.safeParse({ after }).success).toBe(false);
});

it('a translation key leads to its text by ids, not by position', () => {
  const root = { flows: [{ id: 'a', content: { steps: [{ id: 'two', blocks: [{ id: 'title', text: 'Hello' }] }] } }] };
  expect(textAt(root, 'flows.a.content.steps.two.blocks.title.text')).toBe('Hello');
  for (const key of ['flows.a.content.steps.0.blocks.title.text', 'flows.a.content', 'flows.a.content.constructor.name']) expect(textAt(root, key)).toBeUndefined();
});
