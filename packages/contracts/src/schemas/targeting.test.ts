import { describe, expect, it } from 'vitest';
import { elementTargetSchema, pageRuleSchema, personRuleSchema, targetingSchema, traitsSchema } from './index.js';

const ok = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe('targeting', () => {
  const base = {
    pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 1,
  };

  it('refuses an end before the start, across time zones', () => {
    expect(ok(targetingSchema, { ...base, startsAt: '2026-01-01T10:00:00Z', endsAt: '2026-01-01T10:30:00Z' })).toBe(true);
    expect(ok(targetingSchema, { ...base, startsAt: '2026-01-01T10:00:00Z', endsAt: '2026-01-01T10:30:00+02:00' })).toBe(false);
    expect(ok(targetingSchema, { ...base, startsAt: '2026-01-01T10:00:00' })).toBe(false);
  });

  it('refuses unknown repeat and trigger values', () => {
    expect(ok(targetingSchema, { ...base, repeat: 'weekly' })).toBe(false);
    expect(ok(targetingSchema, { ...base, trigger: { type: 'event' } })).toBe(false);
  });

  it('checks page rules', () => {
    expect(ok(pageRuleSchema, { op: 'url_matches', value: '^https://app\\.', join: 'and' })).toBe(true);
    expect(ok(pageRuleSchema, { op: 'url_matches', value: '(', join: 'and' })).toBe(false);
    expect(ok(pageRuleSchema, { op: 'path_is', value: 'home', join: 'and' })).toBe(false);
    expect(ok(pageRuleSchema, { op: 'path_is', value: '/home' })).toBe(false);
  });

  it.each([
    ['path_is', '/home?tab=1'],
    ['path_starts_with', '/home#top'],
    ['path_starts_with', 'home'],
    ['has_param', '=1'],
    ['has_param', ' =1'],
    ['url_contains', ' '],
  ])('refuses the page rule %s %j, which can never match', (op, value) => {
    expect(ok(pageRuleSchema, { op, value, join: 'and' })).toBe(false);
  });

  it.each(['(a+)+$', '((a+))+$', '(?:(?:a*)b)*', '(a|a)*$', '(a?){30}', '(?<n>\\w+){9}', '([)]+)+', '(\\(+)+'])('refuses the pattern %s, which can freeze a page', (value) => {
    expect(ok(pageRuleSchema, { op: 'url_matches', value, join: 'and' })).toBe(false);
  });

  it.each([
    '.*-.*-.*-.*/edit', '.*.*x9', '.*.*.*x9', '(.*)(.*)x', '(?:.+)(?:.*)x', '.+?.*x', 'a+b+c+', '\\w{2,}-\\w{2,}-\\w{2,}',
    '.?'.repeat(30) + 'x', '(a|a)'.repeat(20) + 'x', '.{0,500}-.{0,500}x',
  ])('refuses the pattern %s, which has too many ways to match', (value) => {
    expect(ok(pageRuleSchema, { op: 'url_matches', value, join: 'and' })).toBe(false);
  });

  it.each([
    '^https?://(www\\.)?app\\.(com|nl)/.*/tasks/.*/edit', '/(en|fr|de|nl|es|it|pt|pl|sv|da|no|fi)/.*', '^(?!.*draft).*/edit$',
    '/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/?$', '/\\d{2,4}/.*?/\\w+$', '\\*\\+\\?[*+?]+', '/a/.*|/b/.*',
  ])('accepts the pattern %s, which stays quick', (value) => {
    expect(ok(pageRuleSchema, { op: 'url_matches', value, join: 'and' })).toBe(true);
  });

  it.each(['/projects/\\d+$', '^https://(www\\.)?app\\.', '/(en|fr)/.*', '(ab)+', '(\\d+)?$', '(?!.*draft)', '([+*]){2}', '(\\+)+'])('accepts the pattern %s', (value) => {
    expect(ok(pageRuleSchema, { op: 'url_matches', value, join: 'and' })).toBe(true);
  });

  it.each([
    ['groups', '('.repeat(40_000) + ')'.repeat(40_000)],
    ['open brackets', '['.repeat(60_000)],
  ])('refuses a very long pattern of %s without checking it further', (_, value) => {
    const start = Date.now();
    const { error } = pageRuleSchema.safeParse({ op: 'url_matches', value, join: 'and' });
    expect(Date.now() - start).toBeLessThan(200);
    expect(error?.issues).toMatchObject([{ code: 'too_big', path: ['value'] }]);
  });

  it('accepts a parameter with or without a value', () => {
    for (const value of ['tab', 'tab=1', 'tab=']) expect(ok(pageRuleSchema, { op: 'has_param', value, join: 'and' })).toBe(true);
  });

  it('checks that a person rule has the value its operator needs', () => {
    expect(ok(personRuleSchema, { trait: 'age', op: 'greater_than', value: 3 })).toBe(true);
    expect(ok(personRuleSchema, { trait: 'age', op: 'greater_than', value: 'old' })).toBe(false);
    expect(ok(personRuleSchema, { trait: 'plan', op: 'is' })).toBe(false);
    expect(ok(personRuleSchema, { trait: 'plan', op: 'is_set', value: 'x' })).toBe(false);
  });

  it('allows only primitive traits', () => {
    expect(ok(traitsSchema, { plan: 'pro', seats: 3, admin: true, company: null })).toBe(true);
    expect(ok(traitsSchema, { company: { name: 'x' } })).toBe(false);
    expect(ok(traitsSchema, { tags: ['a'] })).toBe(false);
  });

  it('refuses blank and __proto__ trait names', () => {
    expect(ok(traitsSchema, { ' ': 1 })).toBe(false);
    expect(ok(traitsSchema, JSON.parse('{ "plan": "pro", "__proto__": "x" }'))).toBe(false);
    expect(ok(personRuleSchema, { trait: ' ', op: 'is_set' })).toBe(false);
  });

  it('an element needs a selector and a known grade', () => {
    expect(ok(elementTargetSchema, { selectors: [], grade: 'stable' })).toBe(false);
    expect(ok(elementTargetSchema, { selectors: [{ kind: 'css', value: '#a' }], grade: 'good' })).toBe(false);
    expect(ok(elementTargetSchema, { selectors: [{ kind: 'css', value: '#a' }], grade: 'stable' })).toBe(true);
    expect(ok(elementTargetSchema, { selectors: [{ kind: 'css', value: ' ' }], grade: 'stable' })).toBe(false);
  });
});
