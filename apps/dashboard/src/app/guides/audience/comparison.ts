import type { AttributeDefinition, PersonRule } from '@fnara/contracts';

export type AttributeType = AttributeDefinition['type'];

/** What the list between attribute and value offers. `greater_than` reads differently for numbers and for days. */
export type Comparison = 'is' | 'is_not' | 'contains' | 'more' | 'less' | 'after' | 'before' | 'is_set' | 'is_not_set';

export const COMPARISONS: Record<Comparison, string> = {
  is: 'is',
  is_not: 'is not',
  contains: 'contains',
  more: 'is more than',
  less: 'is less than',
  after: 'is after',
  before: 'is before',
  is_set: 'is set',
  is_not_set: 'is not set',
};

const FITTING: Record<AttributeType, Comparison[]> = {
  text: ['is', 'is_not', 'contains', 'is_set', 'is_not_set'],
  number: ['is', 'is_not', 'more', 'less', 'is_set', 'is_not_set'],
  date: ['after', 'before', 'is_set', 'is_not_set'],
  boolean: ['is', 'is_not', 'is_set', 'is_not_set'],
};

export function comparisonOf(rule: PersonRule): Comparison {
  // A text here is always a date.
  if (rule.op === 'greater_than') return typeof rule.value === 'number' ? 'more' : 'after';
  if (rule.op === 'less_than') return typeof rule.value === 'number' ? 'less' : 'before';
  return rule.op;
}

/** Those that fit the attribute, and the one the rule has: the site can send another type than before. Without a type, all. */
export function comparisonsFor(rule: PersonRule, type: AttributeType | undefined): Comparison[] {
  const all = Object.keys(COMPARISONS) as Comparison[];
  return type ? all.filter((entry) => FITTING[type].includes(entry) || entry === comparisonOf(rule)) : all;
}

export type ValueField = 'text' | 'number' | 'date' | 'boolean';

/** Only a plain decimal number that is kept exactly: `0x10` is not 16, and a longer number would change. */
export function toNumber(text: string): number | undefined {
  const number = /^-?(\d+(\.\d+)?|\.\d+)$/.test(text) ? Number(text) : NaN;
  return Math.abs(number) <= Number.MAX_SAFE_INTEGER ? number : undefined;
}

/** Which field the value is written in. Undefined: the rule has no value. */
export function valueField(rule: PersonRule, type: AttributeType | undefined): ValueField | undefined {
  if (!('value' in rule)) return undefined;
  if (rule.op === 'greater_than' || rule.op === 'less_than') return typeof rule.value === 'number' ? 'number' : 'date';
  if (rule.op === 'contains') return 'text';
  // What does not fit the field would look empty in it.
  if (typeof rule.value === 'boolean' || (type === 'boolean' && /^(true|false|)$/.test(String(rule.value)))) return 'boolean';
  return type === 'number' && (typeof rule.value === 'number' || rule.value === '' || toNumber(String(rule.value)) !== undefined) ? 'number' : 'text';
}

/**
 * A value that was written as text, before the type of the attribute was known, as that type. What does not fit it is
 * empty: the rule is unfinished.
 */
export function fitValue(rule: PersonRule, type: AttributeType | undefined): PersonRule {
  if ((rule.op !== 'is' && rule.op !== 'is_not') || typeof rule.value !== 'string') return rule;
  const text = rule.value.trim().toLowerCase();
  if (!text) return rule;
  if (type === 'number') return { ...rule, value: toNumber(text) ?? '' };
  if (type === 'boolean') return { ...rule, value: ['true', 'yes'].includes(text) ? true : ['false', 'no'].includes(text) ? false : '' };
  return rule;
}

/** What to say about an older value that was kept as text. Empty: it matches as it is. */
export function valueProblem(rule: PersonRule, type: AttributeType | undefined): string {
  const fitted = fitValue(rule, type);
  if (fitted === rule || !('value' in rule) || !('value' in fitted) || String(fitted.value) === rule.value) return '';
  if (fitted.value === '') return `“${rule.value}” is not ${type === 'number' ? 'a number. Write a number, like 12.' : 'yes or no. Write yes or no.'}`;
  return `“${rule.value}” is kept as text, so it may not match. Write it again.`;
}

const today = () => new Date().toISOString().slice(0, 10);

/** The rule with another comparison. A value that still fits stays. */
export function compareWith(rule: PersonRule, comparison: Comparison, type: AttributeType | undefined): PersonRule {
  const { trait } = rule;
  const value = 'value' in rule ? rule.value : undefined;
  const number = typeof value === 'number' ? value : 0;
  const day = typeof value === 'string' && comparisonOf(rule) === (comparison === 'after' ? 'before' : 'after') ? value : today();
  switch (comparison) {
    case 'is_set':
    case 'is_not_set':
      return { trait, op: comparison };
    case 'more':
      return { trait, op: 'greater_than', value: number };
    case 'less':
      return { trait, op: 'less_than', value: number };
    case 'after':
      return { trait, op: 'greater_than', value: day };
    case 'before':
      return { trait, op: 'less_than', value: day };
    case 'contains':
      return { trait, op: comparison, value: value === undefined || typeof value === 'boolean' ? '' : String(value) };
    default:
      return { trait, op: comparison, value: value ?? (type === 'boolean' ? true : '') };
  }
}

/** Where a rule about an attribute starts. */
export function startRule(trait: string, type: AttributeType | undefined): PersonRule {
  return compareWith({ trait, op: 'is_set' }, type ? FITTING[type][0]! : 'is', type);
}
