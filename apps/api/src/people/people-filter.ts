import type { PeopleFilters, PeopleTab, PersonRule } from '@fnara/contracts';

/** SQL conditions on `end_users p`. */
export const TABS: Record<PeopleTab, string> = {
  all: 'true',
  new: `p.first_seen_at > now() - interval '7 days'`,
  active: `p.last_seen_at > now() - interval '30 days'`,
  inactive: `p.last_seen_at <= now() - interval '30 days'`,
};

// Only ASCII digits: `\d` has others too, which no cast reads.
const NUMBER = String.raw`^[+-]?(Infinity|([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]{1,3})?)$`;
const DATE = String.raw`^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}(:[0-5][0-9](\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?)?$`;
/** What JavaScript skips around a number. A cast stops the query at most of these. */
const SPACES = '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

/**
 * The people of a project that match the search and the rules, as a condition on `end_users p`. The tab is apart, because
 * the counts need every tab. Adds its values to `values`.
 */
export function matchPeople(projectId: string, { search, rules }: PeopleFilters, values: unknown[]): string {
  const value = (v: unknown) => `$${values.push(v)}`;
  // Someone who signed in later is in the list once, as the known person.
  const conditions = [`p.project_id = ${value(projectId)}`, 'p.merged_into is null'];
  const text = search?.trim();
  if (text) conditions.push(`position(lower(${value(text)}) in p.search_text) > 0`);
  if (rules?.rules.length) {
    conditions.push(`(${rules.rules.map((rule) => `coalesce(${ruleSql(rule, value)}, false)`).join(rules.match === 'any' ? ' or ' : ' and ')})`);
  }
  return conditions.join(' and ');
}

/**
 * The same answers as `@fnara/targeting`, which would have to read everybody. A test compares the two. They differ for rare values:
 * - greater or less than, with a text like `0x10` or `1e9999`, a day that does not exist (`2026-02-30`), a zone of 16 hours
 *   or more, or the year 0. Here such a trait never passes. And a number with more digits than JavaScript keeps is not rounded.
 * - `contains`, with a number that JavaScript writes with an exponent (`1e+21`). Here it is written in full.
 */
function ruleSql(rule: PersonRule, value: (v: unknown) => string): string {
  const name = `${value(rule.trait)}::text`;
  const trait = `(p.traits ->> ${name})`;
  switch (rule.op) {
    case 'is_set':
      return `${trait} is not null`;
    case 'is_not_set':
      return `${trait} is null`;
    case 'is':
      return isSql(name, rule.value, value);
    case 'is_not':
      return `(${isSql(name, rule.value, value)}) is not true`;
    case 'contains':
      return `position(${value(rule.value)} in ${trait}) > 0`;
    case 'greater_than':
    case 'less_than': {
      const sign = rule.op === 'greater_than' ? '>' : '<';
      const type = `jsonb_typeof(p.traits -> ${name})`;
      // `case`, because Postgres may check the parts of an `and` in any order, and a text that is no number stops the query.
      if (typeof rule.value === 'number') {
        const number = `btrim(${trait}, '${SPACES}')`;
        const limit = `${value(rule.value)}::numeric`;
        // A JSON number needs no look at its text, which is most of the time of a search.
        return `case ${type} when 'number' then (p.traits -> ${name})::numeric ${sign} ${limit}
          when 'string' then case when ${number} ~ '${NUMBER}' then ${number}::numeric ${sign} ${limit} end end`;
      }
      // Without a zone it is UTC.
      const date = `(${trait} || case when ${trait} !~ 'T' then 'T00:00Z' when ${trait} !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' then 'Z' else '' end)`;
      // Seconds, because Postgres cannot read every date that JavaScript writes, such as one in the year 0.
      return `case when ${type} = 'string' and ${trait} ~ '${DATE}' then
        case when pg_input_is_valid(${date}, 'timestamptz') then ${date}::timestamptz ${sign} to_timestamp(${value(Date.parse(rule.value) / 1000)}) end end`;
    }
  }
}

/** The trait is a JSON value that JavaScript writes as the text of the rule. Postgres writes some numbers in another way, such as 1e21. */
function isSql(name: string, wanted: string | number | boolean, value: (v: unknown) => string): string {
  const text = String(wanted);
  // As JSON from here, because `to_jsonb` in the query would run for every person.
  const same = [JSON.stringify(text.toWellFormed())];
  if (text === 'true' || text === 'false' || (Number.isFinite(Number(text)) && String(Number(text)) === text)) same.push(text);
  return `p.traits -> ${name} in (${same.map((json) => `${value(json)}::jsonb`).join(', ')})`;
}
