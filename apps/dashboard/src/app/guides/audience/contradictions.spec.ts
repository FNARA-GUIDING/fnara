import type { PageRule, PersonRule } from '@fnara/contracts';
import { dateProblems, pageContradictions, personContradictions } from './contradictions';

const all = (...rules: PersonRule[]) => personContradictions({ match: 'all', rules });
const any = (...rules: PersonRule[]) => personContradictions({ match: 'any', rules });
const is = (value: string | number | boolean, trait = 'plan'): PersonRule => ({ trait, op: 'is', value });
const isNot = (value: string): PersonRule => ({ trait: 'plan', op: 'is_not', value });
const more = (value: number | string): PersonRule => ({ trait: 'plan', op: 'greater_than', value });
const less = (value: number | string): PersonRule => ({ trait: 'plan', op: 'less_than', value });
const set: PersonRule = { trait: 'plan', op: 'is_set' };
const notSet: PersonRule = { trait: 'plan', op: 'is_not_set' };

describe('rules about people that contradict each other', () => {
  it('are found', () => {
    expect(all(is('pro'), is('free'))).toEqual(['plan cannot be “pro” and also pass the other rules about it.']);
    for (const rules of [
      [is('pro'), isNot('pro')],
      [is('pro'), { trait: 'plan', op: 'contains', value: 'x' }],
      [is(3), more(3)],
      [is('3'), less(2)],
      [is('2026-01-01'), more('2026-01-01')],
      [set, notSet],
      [more(1), notSet],
      [more(5), less(5)],
      [more(1), more(9), less(4)],
      [more('2026-02-01'), less('2026-01-01')],
      [more(1), less('2026-01-01')],
    ] as PersonRule[][]) {
      expect(all(...rules), JSON.stringify(rules)).toHaveLength(1);
    }
  });

  it('are not seen where there are none', () => {
    for (const rules of [
      [],
      [is('pro'), is('admin', 'role')],
      [is(3), is('3')],
      [is('3'), more(2)],
      [isNot('pro'), isNot('free')],
      [isNot('pro'), notSet],
      [more(1), less(5)],
      [more('2026-01-01'), less('2026-02-01'), set],
      // Still being written.
      [is('pro'), is('')],
      [is('a', ''), is('b', '')],
    ] as PersonRule[][]) {
      expect(all(...rules), JSON.stringify(rules)).toEqual([]);
    }
  });

  it('also when one rule is enough, and so everyone passes', () => {
    expect(any(isNot('pro'), isNot('free'))[0]).toContain('let everyone in');
    expect(any(set, notSet)).toHaveLength(1);
    expect(any(is('pro'), isNot('pro'))).toHaveLength(1);
    expect(any(is('pro'), is('free'))).toEqual([]);
    expect(any(isNot('pro'), more(3))).toEqual([]);
  });
});

describe('rules about pages that contradict each other', () => {
  const rule = (op: PageRule['op'], value: string, join: PageRule['join'] = 'and'): PageRule => ({ op, value, join });

  it('are found', () => {
    expect(pageContradictions([rule('path_is', '/a'), rule('path_is', '/b')])).toEqual(['No page fits both “/a” and “/b”. Did you mean “or”?']);
    expect(pageContradictions([rule('path_is', '/a'), rule('path_starts_with', '/b')])).toHaveLength(1);
    expect(pageContradictions([rule('path_starts_with', '/b'), rule('path_is', '/a')])).toHaveLength(1);
    expect(pageContradictions([rule('path_starts_with', '/a'), rule('path_starts_with', '/b')])).toHaveLength(1);
    expect(pageContradictions([rule('url_contains', 'trips'), rule('url_not_contains', 'trip')])).toHaveLength(1);
    expect(pageContradictions([rule('path_is', '/a'), rule('path_is', '/b'), rule('path_is', '/c', 'or')])[0]).toContain('joined with “or” still work');
  });

  it('are not seen where there are none', () => {
    expect(pageContradictions([rule('path_is', '/a'), rule('path_is', '/b', 'or')])).toEqual([]);
    expect(pageContradictions([rule('path_is', '/a'), rule('path_is', '/a/')])).toEqual([]);
    // `/trips/` also passes `path is /trips`.
    expect(pageContradictions([rule('path_is', '/trips'), rule('path_starts_with', '/trips/')])).toEqual([]);
    expect(pageContradictions([rule('path_starts_with', '/a'), rule('path_starts_with', '/a/b')])).toEqual([]);
    expect(pageContradictions([rule('path_is', '/a'), rule('path_is', '')])).toEqual([]);
  });
});

it('says when the dates leave no time', () => {
  const now = Date.parse('2026-06-01T00:00:00Z');
  expect(dateProblems({ startsAt: '2026-07-02T00:00:00Z', endsAt: '2026-07-02T00:00:00Z' }, now)).toEqual(['The end has to be after the start.']);
  expect(dateProblems({ endsAt: '2026-05-01T00:00:00Z' }, now)[0]).toContain('in the past');
  expect(dateProblems({ startsAt: '2026-05-01T00:00:00Z', endsAt: '2026-07-02T00:00:00Z' }, now)).toEqual([]);
  expect(dateProblems({ startsAt: '2026-05-01T00:00:00Z' }, now)).toEqual([]);
});
