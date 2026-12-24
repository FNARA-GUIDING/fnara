import type { PageRule } from '@fnara/contracts';

export interface PageRuleCheck {
  rule: PageRule;
  passed: boolean;
}

/** In browsers and in Node. Declared here because this package has neither's types. */
declare const URL: new (url: string) => { pathname: string; searchParams: { getAll(name: string): string[] } };

/** Someone writing a rule types `/café`, the browser reports `/caf%C3%A9`. */
function readable(text: string): string {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

/** The time a pattern takes grows much faster than the address. The page waits for it. */
const PATTERN_ADDRESS_LENGTH = 500;

const withoutEndSlash = (path: string) => path.replace(/(.)\/+$/, '$1');

function passes({ op, value }: PageRule, address: string): boolean {
  const url = readable(address);
  const wanted = readable(value);
  if (op === 'url_contains') return url.includes(wanted);
  if (op === 'url_not_contains') return !url.includes(wanted);
  try {
    if (op === 'url_matches') {
      const pattern = new RegExp(value);
      const matches = (text: string) => pattern.test(text.slice(0, PATTERN_ADDRESS_LENGTH));
      return matches(address) || (url !== address && matches(url));
    }
    const { pathname, searchParams } = new URL(address);
    const path = readable(pathname);
    if (op === 'path_is') return withoutEndSlash(path) === withoutEndSlash(wanted);
    if (op === 'path_starts_with') return path.startsWith(wanted);
    if (op === 'has_param') {
      const [, name = '', expected] = /^\s*([^=]*?)\s*(?:=(.*))?$/s.exec(wanted) ?? [];
      const found = searchParams.getAll(name);
      return expected === undefined ? found.length > 0 : found.includes(expected);
    }
  } catch {
    // Not a pattern this browser knows, or not an address.
  }
  return false;
}

export const checkPageRules = (rules: PageRule[], address: string): PageRuleCheck[] =>
  rules.map((rule) => ({ rule, passed: passes(rule, address) }));

/** `a and b or c` is `(a and b) or c`. No rules: every page. */
export function pageMatches(checks: PageRuleCheck[]): boolean {
  let group = true;
  for (const [index, { rule, passed }] of checks.entries()) {
    if (index && rule.join === 'or') {
      if (group) return true;
      group = true;
    }
    group &&= passed;
  }
  return group;
}
