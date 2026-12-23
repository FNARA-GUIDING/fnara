import type { ElementTarget } from './element.js';

export interface PageRule {
  /**
   * `path_*` test the path, `url_*` the full address. `url_matches` takes a regular expression, without repeats inside a repeated group
   * and with `*` or `+` at most twice. It sees the first 500 characters of the address.
   * `has_param` takes `name` or `name=value`.
   */
  op: 'path_is' | 'path_starts_with' | 'url_contains' | 'url_not_contains' | 'url_matches' | 'has_param';
  value: string;
  /** Joins this rule to the one before it. `and` binds tighter than `or`. Ignored on the first rule. */
  join: 'and' | 'or';
}

/** A missing trait passes only `is_not` and `is_not_set`. */
export type PersonRule =
  /** Compared as text: `3` is `"3"`. Capitals count, here and in `contains`. */
  | { trait: string; op: 'is' | 'is_not'; value: string | number | boolean }
  | { trait: string; op: 'contains'; value: string }
  /** A number, or an ISO date or date-time. A trait of another type does not pass. */
  | { trait: string; op: 'greater_than' | 'less_than'; value: number | string }
  | { trait: string; op: 'is_set' | 'is_not_set' };

export interface PersonRules {
  match: 'all' | 'any';
  /** Empty: everyone. */
  rules: PersonRule[];
}

export type Trigger =
  | { type: 'page_load' }
  /** Only when the person or another flow starts it. */
  | { type: 'manual' }
  | { type: 'event'; name: string }
  | { type: 'click'; element: ElementTarget }
  /** When the element appears on the page. */
  | { type: 'element'; element: ElementTarget };

/** `once`: never again once finished or closed. `until`: on later visits until finished. */
export type Repeat = 'once' | 'until' | 'always';

/** Readable by anyone who opens the release file. Never put secrets in rules. */
export interface Targeting {
  /** Empty: every page. */
  pages: PageRule[];
  people: PersonRules;
  trigger: Trigger;
  repeat: Repeat;
  delaySeconds: number;
  /** 0 to 100. The highest goes first. */
  priority: number;
  /** ISO date-time with a time zone. */
  startsAt?: string;
  endsAt?: string;
}
