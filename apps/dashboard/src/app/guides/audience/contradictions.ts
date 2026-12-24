import type { PageRule, PersonRule, PersonRules, Targeting } from '@fnara/contracts';
import { valueText } from '../../people/rule-text';

/** A rule that is still being written says nothing yet. */
const isWritten = (rule: PersonRule) => rule.trait.trim() !== '' && !('value' in rule && rule.value === '');

const number = (value: string | number | boolean): number => (typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN);
const date = (value: string | number | boolean): number => (typeof value === 'string' && /^\d{4}-\d\d-\d\d/.test(value) ? Date.parse(value) : NaN);

/** Whether an attribute with this value passes the rule, as `@fnara/targeting` would say. */
function fits(value: string | number | boolean, rule: PersonRule): boolean {
  switch (rule.op) {
    case 'is':
      return String(value) === String(rule.value);
    case 'is_not':
      return String(value) !== String(rule.value);
    case 'contains':
      return String(value).includes(rule.value);
    case 'is_set':
      return true;
    case 'is_not_set':
      return false;
    default: {
      const read = typeof rule.value === 'number' ? number : date;
      const difference = read(value) - read(rule.value);
      return rule.op === 'greater_than' ? difference > 0 : difference < 0;
    }
  }
}

/** Why no value of one attribute can pass all these rules. Undefined when one can, or when we cannot tell. */
function clash(rules: PersonRule[]): string | undefined {
  const trait = rules[0]!.trait;
  const [exact] = rules.flatMap((rule) => (rule.op === 'is' ? [rule] : []));
  if (exact) return rules.every((rule) => fits(exact.value, rule)) ? undefined : `${trait} cannot be ${valueText(exact.value)} and also pass the other rules about it.`;
  // Without the attribute, only `is_not` passes beside it.
  if (rules.some(({ op }) => op === 'is_not_set')) return rules.every(({ op }) => op === 'is_not_set' || op === 'is_not') ? undefined : `${trait} cannot be set and not set at once.`;
  const bounds = rules.flatMap((rule) => (rule.op === 'greater_than' || rule.op === 'less_than' ? [rule] : []));
  if (new Set(bounds.map(({ value }) => typeof value)).size > 1) return `${trait} cannot be a number and a date at once.`;
  const read = typeof bounds[0]?.value === 'number' ? number : date;
  const least = Math.max(...bounds.flatMap((rule) => (rule.op === 'greater_than' ? [read(rule.value)] : [])));
  const most = Math.min(...bounds.flatMap((rule) => (rule.op === 'less_than' ? [read(rule.value)] : [])));
  return least >= most ? `No value of ${trait} is that high and that low at once.` : undefined;
}

const byTrait = (rules: PersonRule[]): PersonRule[][] => [...new Set(rules.map(({ trait }) => trait))].map((name) => rules.filter(({ trait }) => trait === name));

/** What passes exactly when the rule does not. Undefined when no rule says that. */
function opposite(rule: PersonRule): PersonRule | undefined {
  const { trait } = rule;
  if (rule.op === 'is') return { trait, op: 'is_not', value: rule.value };
  if (rule.op === 'is_not') return { trait, op: 'is', value: rule.value };
  if (rule.op === 'is_set') return { trait, op: 'is_not_set' };
  return rule.op === 'is_not_set' ? { trait, op: 'is_set' } : undefined;
}

export function personContradictions({ match, rules }: PersonRules): string[] {
  const written = rules.filter(isWritten);
  if (match === 'all') return byTrait(written).flatMap((group) => clash(group) ?? []);
  // Everyone passes one of the rules when nobody can fail all of them.
  const everyone = byTrait(written.flatMap((rule) => opposite(rule) ?? [])).find((group) => clash(group));
  return everyone ? [`These rules let everyone in, because one is enough: every user passes one of those about ${everyone[0]!.trait}. Did you mean “all of the rules”?`] : [];
}

const path = (value: string) => value.replace(/(.)\/+$/, '$1');

/** Whether no address passes both. Only for what is certain. */
function excludes(a: PageRule, b: PageRule): boolean {
  if (a.op === 'path_is') {
    if (b.op === 'path_is') return path(a.value) !== path(b.value);
    if (b.op === 'path_starts_with') return !a.value.startsWith(b.value) && !`${path(a.value)}/`.startsWith(b.value);
  }
  if (a.op === 'path_starts_with' && b.op === 'path_starts_with') return !a.value.startsWith(b.value) && !b.value.startsWith(a.value);
  return b.op === 'url_not_contains' && ['path_starts_with', 'url_contains'].includes(a.op) && a.value.includes(b.value);
}

/** `a and b or c` is `(a and b) or c`. */
export function pageGroups(rules: PageRule[]): PageRule[][] {
  const groups: PageRule[][] = [];
  for (const [index, rule] of rules.entries()) {
    if (!index || rule.join === 'or') groups.push([rule]);
    else groups.at(-1)!.push(rule);
  }
  return groups;
}

export function pageContradictions(rules: PageRule[]): string[] {
  const groups = pageGroups(rules.filter(({ value }) => value.trim()));
  const impossible = groups.flatMap((group) => {
    const pair = group.flatMap((a) => group.filter((b) => excludes(a, b)).map((b) => [a, b] as const))[0];
    return pair ? [pair] : [];
  });
  return impossible.map(
    ([a, b]) =>
      `No page fits both “${a.value}” and “${b.value}”${a.op === b.op ? '. Did you mean “or”?' : '.'}${groups.length > impossible.length ? ' The rules joined with “or” still work.' : ''}`,
  );
}

export function dateProblems({ startsAt, endsAt }: Pick<Targeting, 'startsAt' | 'endsAt'>, now = Date.now()): string[] {
  if (!endsAt) return [];
  if (startsAt && Date.parse(startsAt) >= Date.parse(endsAt)) return ['The end has to be after the start.'];
  return Date.parse(endsAt) <= now ? ['The end is in the past, so nobody sees this guide.'] : [];
}
