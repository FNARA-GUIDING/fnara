import type { PersonRule, PersonRules, Traits, TraitValue } from '@fnara/contracts';

export interface PersonRuleCheck {
  rule: PersonRule;
  passed: boolean;
  /** What the person has. `null` when it is missing. */
  value: TraitValue;
}

const ISO_DATE = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/;

/** NaN when it is not an ISO date. A time without a zone is UTC: read as local time, the browser and the API would disagree. */
function toDate(value: TraitValue): number {
  const [text, time, , , zone] = (typeof value === 'string' && ISO_DATE.exec(value)) || [];
  return text ? Date.parse(time && !zone ? `${text}Z` : text) : NaN;
}

/** NaN when it is not a number. Sites often send numbers as text. */
const toNumber = (value: TraitValue): number =>
  typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;

function passes(rule: PersonRule, value: TraitValue): boolean {
  switch (rule.op) {
    case 'is_set':
      return value !== null;
    case 'is_not_set':
      return value === null;
    // Compared as text, so `3` is `"3"`. A missing trait is nothing, not the text "null".
    case 'is':
      return value !== null && String(value) === String(rule.value);
    case 'is_not':
      return value === null || String(value) !== String(rule.value);
    case 'contains':
      return value !== null && String(value).includes(rule.value);
    // A missing trait or the wrong type is NaN: neither greater nor less.
    case 'greater_than':
    case 'less_than': {
      const read = typeof rule.value === 'number' ? toNumber : toDate;
      const difference = read(value) - read(rule.value);
      return rule.op === 'greater_than' ? difference > 0 : difference < 0;
    }
    default:
      return false;
  }
}

export function checkPersonRules({ rules }: PersonRules, traits: Traits): PersonRuleCheck[] {
  return rules.map((rule) => {
    // Own keys only: `constructor` is not a trait.
    const value = (Object.prototype.hasOwnProperty.call(traits, rule.trait) ? traits[rule.trait] : null) ?? null;
    return { rule, passed: passes(rule, value), value };
  });
}

/** No rules: everyone. */
export function personMatches({ match }: PersonRules, checks: PersonRuleCheck[]): boolean {
  if (!checks.length) return true;
  return match === 'any' ? checks.some((c) => c.passed) : checks.every((c) => c.passed);
}
