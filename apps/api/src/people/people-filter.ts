import type { PeopleFilters, PeopleTab, PersonRule } from '@fnara/contracts';

/** SQL conditions on `end_users p`. */
export const TABS: Record<PeopleTab, string> = {
  all: 'true',
  new: `p.first_seen_at > now() - interval '7 days'`,
  active: `p.last_seen_at > now() - interval '30 days'`,
  inactive: `p.last_seen_at <= now() - interval '30 days'`,
};

const NUMBER = String.raw`^\s*[+-]?(Infinity|(\d+\.?\d*|\.\d+)([eE][+-]?\d{1,3})?)\s*$`;
const DATE = String.raw`^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$`;

/**
 * The people of a project that match the search and the rules, as a condition on `end_users p`. The tab is apart, because
 * the counts need every tab. Adds its values to `values`.
 */
export function matchPeople(projectId: string, { search, rules }: PeopleFilters, values: unknown[]): string {
  const value = (v: unknown) => `$${values.push(v)}`;
  // Someone who signed in later is in the list once, as the known person.
  const conditions = [`p.project_id = ${value(projectId)}`, 'p.merged_into is null'];
  const text = search?.trim();
  // Escaped like the JSON in the column.
  if (text) conditions.push(`position(lower(${value(JSON.stringify(text).slice(1, -1))}) in p.search_text) > 0`);
  if (rules?.rules.length) {
    conditions.push(`(${rules.rules.map((rule) => `coalesce(${ruleSql(rule, value)}, false)`).join(rules.match === 'any' ? ' or ' : ' and ')})`);
  }
  return conditions.join(' and ');
}

/** The same answers as `@fnara/targeting`, which would have to read everybody. A test compares the two. */
function ruleSql(rule: PersonRule, value: (v: unknown) => string): string {
  const name = `${value(rule.trait)}::text`;
  const trait = `(p.traits ->> ${name})`;
  switch (rule.op) {
    case 'is_set':
      return `${trait} is not null`;
    case 'is_not_set':
      return `${trait} is null`;
    case 'is':
      return `${trait} = ${value(String(rule.value))}`;
    case 'is_not':
      return `${trait} is distinct from ${value(String(rule.value))}`;
    case 'contains':
      return `position(${value(rule.value)} in ${trait}) > 0`;
    case 'greater_than':
    case 'less_than': {
      const sign = rule.op === 'greater_than' ? '>' : '<';
      const type = `jsonb_typeof(p.traits -> ${name})`;
      // `case`, because Postgres may check the parts of an `and` in any order, and a text that is no number stops the query.
      if (typeof rule.value === 'number') {
        return `case when ${type} in ('number', 'string') and ${trait} ~ '${NUMBER}' then ${trait}::numeric ${sign} ${value(rule.value)}::numeric end`;
      }
      // Without a zone it is UTC.
      const date = `(${trait} || case when ${trait} !~ 'T' then 'T00:00Z' when ${trait} !~ '(Z|[+-]\\d\\d:\\d\\d)$' then 'Z' else '' end)`;
      return `case when ${type} = 'string' and ${trait} ~ '${DATE}' then
        case when pg_input_is_valid(${date}, 'timestamptz') then ${date}::timestamptz ${sign} ${value(new Date(rule.value).toISOString())}::timestamptz end end`;
    }
  }
}
