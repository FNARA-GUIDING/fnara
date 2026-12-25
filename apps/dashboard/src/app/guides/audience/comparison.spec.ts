import type { PersonRule } from '@fnara/contracts';
import { personRuleSchema } from '@fnara/contracts/schemas';
import { COMPARISONS, type Comparison, compareWith, comparisonOf, comparisonsFor, fitValue, startRule, valueField, valueProblem } from './comparison';

describe('comparisons', () => {
  it('fit the type of the attribute', () => {
    const offered = (type: Parameters<typeof startRule>[1]) => comparisonsFor(startRule('a', type), type);
    expect(offered('number')).toContain('more');
    expect(offered('number')).not.toContain('contains');
    expect(offered('date')).toEqual(['after', 'before', 'is_set', 'is_not_set']);
    expect(offered('boolean')).not.toContain('more');
    expect(offered(undefined)).toHaveLength(9);
  });

  it('keep the one a rule has, also when the attribute is of another type now', () => {
    expect(comparisonsFor({ trait: 'plan', op: 'greater_than', value: 3 }, 'text')).toContain('more');
  });

  it('can make every rule of the contracts, and read it back', () => {
    for (const comparison of Object.keys(COMPARISONS) as Comparison[]) {
      const rule = compareWith({ trait: 'a', op: 'is', value: 'x' }, comparison, undefined);
      expect(comparisonOf(rule)).toBe(comparison);
      expect(personRuleSchema.safeParse(rule).success).toBe(true);
    }
  });

  it('keep a value that still fits', () => {
    expect(compareWith({ trait: 'a', op: 'greater_than', value: 5 }, 'less', 'number')).toEqual({ trait: 'a', op: 'less_than', value: 5 });
    expect(compareWith({ trait: 'a', op: 'greater_than', value: '2026-01-02' }, 'before', 'date')).toEqual({ trait: 'a', op: 'less_than', value: '2026-01-02' });
    expect(compareWith({ trait: 'a', op: 'is', value: 'pro' }, 'contains', 'text')).toEqual({ trait: 'a', op: 'contains', value: 'pro' });
    expect(compareWith({ trait: 'a', op: 'is', value: 'pro' }, 'more', undefined)).toEqual({ trait: 'a', op: 'greater_than', value: 0 });
  });

  it('write each value in a field that can show it', () => {
    const is = (value: string | number | boolean): PersonRule => ({ trait: 'a', op: 'is', value });
    expect(valueField(is(3), 'number')).toBe('number');
    expect(valueField(is(''), 'number')).toBe('number');
    expect(valueField(is('many'), 'number')).toBe('text');
    expect(valueField(is(true), undefined)).toBe('boolean');
    expect(valueField(is('pro'), 'boolean')).toBe('text');
    expect(valueField({ trait: 'a', op: 'is_set' }, 'text')).toBeUndefined();
  });

  it('turn only a plain number that is kept exactly into a number', () => {
    const is = (value: string): PersonRule => ({ trait: 'a', op: 'is', value });
    for (const [written, value] of [['12', 12], [' -1.50 ', -1.5], ['.5', 0.5], ['9007199254740991', 9007199254740991]] as const) {
      expect(fitValue(is(written), 'number')).toEqual({ trait: 'a', op: 'is', value });
    }
    for (const written of ['0x10', '1e3', '+5', '5.', 'Infinity', '9007199254740993']) {
      expect(fitValue(is(written), 'number')).toEqual(is(''));
      // An older one stays in a field that can show it, and says what to do.
      expect(valueField(is(written), 'number')).toBe('text');
      expect(valueProblem(is(written), 'number')).toBe(`“${written}” is not a number. Write a number, like 12.`);
    }
  });
});
