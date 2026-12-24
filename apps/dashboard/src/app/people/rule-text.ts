import type { PageRule, PersonRule, TraitValue } from '@fnara/contracts';

/** A text in quotes, so that an empty one or one with spaces can be seen. */
export function valueText(value: TraitValue): string {
  if (value === null) return 'not set';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return typeof value === 'number' ? String(value) : `“${value}”`;
}

/** `plan is “pro”` */
export function personRuleText(rule: PersonRule): string {
  switch (rule.op) {
    case 'is_set':
      return `${rule.trait} is set`;
    case 'is_not_set':
      return `${rule.trait} is not set`;
    case 'is':
      return `${rule.trait} is ${valueText(rule.value)}`;
    case 'is_not':
      return `${rule.trait} is not ${valueText(rule.value)}`;
    case 'contains':
      return `${rule.trait} contains ${valueText(rule.value)}`;
    // A text here is always a date.
    case 'greater_than':
      return `${rule.trait} is ${typeof rule.value === 'number' ? 'more than' : 'after'} ${rule.value}`;
    case 'less_than':
      return `${rule.trait} is ${typeof rule.value === 'number' ? 'less than' : 'before'} ${rule.value}`;
  }
}

const PAGE_RULES: Record<PageRule['op'], string> = {
  path_is: 'Path is',
  path_starts_with: 'Path starts with',
  url_contains: 'Address contains',
  url_not_contains: 'Address does not contain',
  url_matches: 'Address matches the pattern',
  has_param: 'Address has the parameter',
};

export const pageRuleText = ({ op, value }: PageRule): string => `${PAGE_RULES[op]} ${value}`;
