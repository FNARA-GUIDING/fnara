/**
 * Inputs with the answer they must give. The tests of this package, the SDK and the API all run them.
 * Test data: never import it from code that ships.
 */
import type { Flow, FrequencyLimits, PageRule, PersonRule, Release, Repeat, Targeting, Traits, TraitValue } from '@fnara/contracts';
import type { Cause, Decision, FlowHistory, Situation } from './decide.js';

export interface TargetingCase {
  name: string;
  release: Release;
  situation: Situation;
  /** One line per flow, in the order of the decisions. See `summary`. */
  expected: string[];
}

/** `<flow id>: show`, or the reason as `<flow id>: <check> <result>`. */
export const summary = (decisions: Decision[]): string[] =>
  decisions.map(({ flow, reason }) => `${flow.id}: ${reason ? `${reason.type} ${reason.result}` : 'show'}`);

const NOW = Date.parse('2026-06-15T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const HOME = 'https://app.example.com/home';

function guide(id: string, targeting: Partial<Targeting> = {}): Flow {
  return {
    id,
    version: 1,
    type: 'announcement',
    content: { format: 'modal', size: 'small', dismissible: true, blocks: [{ id: 'text', type: 'text', text: 'Hello' }] },
    targeting: {
      pages: [],
      people: { match: 'all', rules: [] },
      trigger: { type: 'page_load' },
      repeat: 'always',
      delaySeconds: 0,
      priority: 50,
      ...targeting,
    },
  };
}

const helpCenter: Flow = {
  id: 'help',
  version: 1,
  type: 'resource_center',
  content: { title: 'Help', search: false, tabs: false, button: { label: 'Help', corner: 'bottom-right' }, sections: [] },
  targeting: guide('').targeting,
};

function make(name: string, flows: Flow[], situation: Partial<Situation>, expected: string[], frequency: FrequencyLimits = {}): TargetingCase {
  return {
    name,
    release: {
      schemaVersion: 1,
      number: 1,
      theme: { accentColor: '#4f46e5', fontFamily: 'sans-serif', radius: 8 },
      languages: { main: { code: 'en', direction: 'ltr' }, translations: [] },
      frequency,
      flows,
      updates: [],
      articles: { collections: [], items: [], searchFiles: {} },
    },
    situation: {
      cause: { type: 'page_load' },
      url: HOME,
      traits: {},
      now: NOW,
      pageAt: NOW,
      visitAt: NOW - 10 * MINUTE,
      history: {},
      ...situation,
    },
    expected,
  };
}

const pageRows: [op: PageRule['op'], value: string, address: string, matches: boolean][] = [
  ['path_is', '/home', HOME, true],
  ['path_is', '/home', `${HOME}/?tab=1#top`, true],
  ['path_is', '/home/', HOME, true],
  ['path_is', '/', 'https://app.example.com', true],
  ['path_is', '/home', `${HOME}/settings`, false],
  ['path_is', '/Home', HOME, false],
  ['path_is', '/café/مرحبا', 'https://app.example.com/caf%C3%A9/%D9%85%D8%B1%D8%AD%D8%A8%D8%A7', true],
  ['path_is', '/100%', 'https://app.example.com/100%', true],
  ['path_is', '/home', 'not an address', false],
  ['path_starts_with', '/projects', 'https://app.example.com/projects/7', true],
  ['path_starts_with', '/projects', 'https://app.example.com/home?next=/projects', false],
  ['path_starts_with', '/', 'https://app.example.com', true],
  ['url_contains', 'example.com/home?tab', `${HOME}?tab=1`, true],
  ['url_contains', 'مرحبا', 'https://app.example.com/#%D9%85%D8%B1%D8%AD%D8%A8%D8%A7', true],
  ['url_contains', 'settings', HOME, false],
  ['url_not_contains', 'embed=1', HOME, true],
  ['url_not_contains', 'embed=1', `${HOME}?embed=1`, false],
  ['url_matches', '/projects/\\d+$', 'https://app.example.com/projects/42', true],
  ['url_matches', '/projects/\\d+$', 'https://app.example.com/projects/new', false],
  ['url_matches', '/café$', 'https://app.example.com/caf%C3%A9', true],
  ['url_matches', '/caf%C3%A9$', 'https://app.example.com/caf%C3%A9', true],
  ['url_matches', '(', HOME, false],
  // Only the start of a very long address counts for a pattern.
  ['url_matches', '/home.*a', `${HOME}?q=${'a'.repeat(600)}z`, true],
  ['url_matches', 'z$', `${HOME}?q=${'a'.repeat(600)}z`, false],
  ['url_contains', 'az', `${HOME}?q=${'a'.repeat(600)}z`, true],
  ['has_param', 'tab', `${HOME}?a=1&tab=2`, true],
  ['has_param', 'tab', `${HOME}?tab`, true],
  ['has_param', 'tab', `${HOME}?table=2#tab`, false],
  ['has_param', ' tab', `${HOME}?tab=2`, true],
  ['has_param', 'tab=2', `${HOME}?tab=1&tab=2`, true],
  ['has_param', 'tab=2', `${HOME}?tab=22`, false],
  ['has_param', 'tab=', `${HOME}?tab=`, true],
  ['has_param', 'tab=', `${HOME}?tab=1`, false],
  ['has_param', 'q=a b=c', `${HOME}?q=a+b%3Dc`, true],
];

/** T and F: a rule that is true or false on this page. */
const joinRows: [rules: string, matches: boolean][] = [
  ['', true],
  ['or F', false],
  ['or T', true],
  ['and T and F', false],
  ['and T or F', true],
  ['and F or T', true],
  ['and T or F and F', true],
  ['and F and T or F', false],
  ['and F or T and T', true],
  ['and F or T and F', false],
];

const joined = (text: string): PageRule[] =>
  [...text.matchAll(/(and|or) ([TF])/g)].map(([, join, letter]) => ({
    op: 'url_contains',
    value: letter === 'T' ? 'home' : 'nowhere',
    join: join as PageRule['join'],
  }));

type Row = [op: PersonRule['op'], wanted: string | number | boolean | undefined, has: TraitValue | undefined, matches: boolean];
const personRows: Row[] = [
  ['is', 'pro', 'pro', true],
  ['is', 'pro', 'Pro', false],
  ['is', 3, '3', true],
  ['is', 'true', true, true],
  ['is', true, false, false],
  ['is', 0, false, false],
  ['is', 'pro', undefined, false],
  ['is', 'null', null, false],
  ['is_not', 'free', 'pro', true],
  ['is_not', 'free', 'free', false],
  ['is_not', 3, '3', false],
  ['is_not', 'free', undefined, true],
  ['is_not', 'null', null, true],
  ['contains', '@example.com', 'a@example.com', true],
  ['contains', '@example.com', 'a@example.org', false],
  ['contains', '23', 1234, true],
  ['contains', 'a', undefined, false],
  ['contains', 'null', null, false],
  ['greater_than', 5, 6, true],
  ['greater_than', 5, 5, false],
  ['greater_than', 5, '10', true],
  ['greater_than', -1, '', false],
  ['greater_than', -1, 'many', false],
  ['greater_than', -1, true, false],
  ['greater_than', -1, null, false],
  ['greater_than', -1, undefined, false],
  ['greater_than', '2026-01-01', '2026-01-02', true],
  ['greater_than', '2026-01-01', '2026-01-01', false],
  ['greater_than', '2026-01-01T10:00:00+02:00', '2026-01-01T08:30:00Z', true],
  ['greater_than', '2026-01-01T08:00:00Z', '2026-01-01T09:00', true],
  ['greater_than', '2026-01-01', 1_800_000_000_000, false],
  ['greater_than', '2026-01-01', '02/01/2027', false],
  ['less_than', 5, 4, true],
  ['less_than', 5, 5, false],
  ['less_than', 5, '10', false],
  ['less_than', 5, '', false],
  ['less_than', 5, false, false],
  ['less_than', 5, null, false],
  ['less_than', 5, undefined, false],
  ['less_than', '2026-01-01', '2025-12-31T23:59:59Z', true],
  ['less_than', '2026-01-01', 'soon', false],
  ['is_set', undefined, 0, true],
  ['is_set', undefined, false, true],
  ['is_set', undefined, '', true],
  ['is_set', undefined, null, false],
  ['is_set', undefined, undefined, false],
  ['is_not_set', undefined, null, true],
  ['is_not_set', undefined, undefined, true],
  ['is_not_set', undefined, 'x', false],
];

const personRule = (trait: string, op: PersonRule['op'], value?: Row[1]) =>
  ({ trait, op, ...(value !== undefined && { value }) }) as PersonRule;
const isPro = personRule('plan', 'is', 'pro');
const isAdmin = personRule('admin', 'is', true);

const matchRows: [match: 'all' | 'any', traits: Traits, matches: boolean][] = [
  ['all', { plan: 'pro', admin: true }, true],
  ['all', { plan: 'pro' }, false],
  ['any', { plan: 'pro' }, true],
  ['any', {}, false],
];

const seen = (state: FlowHistory['state'], ago: number): FlowHistory => ({
  state,
  shownAt: NOW - ago,
  ...(state !== 'started' && { endedAt: NOW - ago }),
});

const repeatRows: [repeat: Repeat, history: FlowHistory | undefined, cause: Cause['type'], expected: string][] = [
  ['once', undefined, 'page_load', 'show'],
  ['once', seen('started', MINUTE), 'page_load', 'show'],
  ['once', seen('dismissed', 90 * 24 * HOUR), 'page_load', 'repeat failed'],
  ['once', seen('completed', 90 * 24 * HOUR), 'page_load', 'repeat failed'],
  ['until', seen('started', MINUTE), 'page_load', 'show'],
  // The visit began 10 minutes ago.
  ['until', seen('dismissed', 9 * MINUTE), 'page_load', 'repeat waiting'],
  ['until', seen('dismissed', 11 * MINUTE), 'page_load', 'show'],
  ['until', seen('completed', 90 * 24 * HOUR), 'page_load', 'repeat failed'],
  ['always', seen('dismissed', MINUTE), 'page_load', 'show'],
  ['always', seen('completed', MINUTE), 'page_load', 'show'],
  // Here the person came to the page 2 minutes ago.
  ['always', seen('dismissed', MINUTE), 'identify', 'repeat waiting'],
  ['always', seen('dismissed', 3 * MINUTE), 'identify', 'show'],
];

const element = { selectors: [{ kind: 'css' as const, value: '#a' }], grade: 'stable' as const };
const triggered = [
  guide('load'),
  guide('manual', { trigger: { type: 'manual' } }),
  guide('event', { trigger: { type: 'event', name: 'saved' } }),
  guide('click', { trigger: { type: 'click', element } }),
  guide('element', { trigger: { type: 'element', element } }),
];
const triggerRows: [cause: Cause, starts: string][] = [
  [{ type: 'page_load' }, 'load'],
  [{ type: 'identify' }, 'load'],
  [{ type: 'event', name: 'saved' }, 'event'],
  [{ type: 'event', name: 'load' }, 'none'],
  [{ type: 'click' }, 'click'],
  [{ type: 'element' }, 'element'],
];

const a = guide('a');
const b = guide('b');

export const cases: TargetingCase[] = [
  ...pageRows.map(([op, value, url, matches]) =>
    make(`page: ${op} "${value}" on ${url}`, [guide('a', { pages: [{ op, value, join: 'and' }] })], { url }, [
      matches ? 'a: show' : 'a: page waiting',
    ]),
  ),
  ...joinRows.map(([rules, matches]) =>
    make(`pages joined: "${rules}"`, [guide('a', { pages: joined(rules) })], {}, [matches ? 'a: show' : 'a: page waiting']),
  ),
  ...personRows.map(([op, wanted, has, matches]) =>
    make(
      `person: ${JSON.stringify(has)} ${op} ${JSON.stringify(wanted)}`,
      [guide('a', { people: { match: 'all', rules: [personRule('t', op, wanted)] } })],
      { traits: has === undefined ? {} : { t: has } },
      [matches ? 'a: show' : 'a: person failed'],
    ),
  ),
  ...matchRows.map(([match, traits, matches]) =>
    make(`${match} rules for ${JSON.stringify(traits)}`, [guide('a', { people: { match, rules: [isPro, isAdmin] } })], { traits }, [
      matches ? 'a: show' : 'a: person failed',
    ]),
  ),
  make('any of no rules is everyone', [guide('a', { people: { match: 'any', rules: [] } })], {}, ['a: show']),
  make('a trait named like an object method is missing', [guide('a', { people: { match: 'all', rules: [personRule('constructor', 'is_set')] } })], {}, [
    'a: person failed',
  ]),
  ...repeatRows.map(([repeat, history, cause, expected]) =>
    make(
      `repeat ${repeat}, ${history ? `${history.state} ${(NOW - history.shownAt) / MINUTE} minutes ago` : 'never shown'}, on ${cause}`,
      [guide('a', { repeat })],
      { cause: { type: cause } as Cause, pageAt: cause === 'identify' ? NOW - 2 * MINUTE : NOW, history: history ? { a: history } : {} },
      [`a: ${expected}`],
    ),
  ),
  ...triggerRows.map(([cause, starts]) =>
    make(
      `trigger on ${JSON.stringify(cause)}`,
      triggered,
      { cause },
      triggered.map(({ id }) => `${id}: ${id === starts ? 'show' : 'trigger waiting'}`),
    ),
  ),
  make(
    'repeat until, shown the day before and closed in this visit',
    [guide('a', { repeat: 'until' })],
    { history: { a: { state: 'dismissed', shownAt: NOW - 24 * HOUR, endedAt: NOW - MINUTE } } },
    ['a: repeat waiting'],
  ),
  make('before the start', [guide('a', { startsAt: '2026-06-15T12:00:01Z' })], {}, ['a: start waiting']),
  make('at the start, in another time zone', [guide('a', { startsAt: '2026-06-15T14:00:00+02:00' })], {}, ['a: show']),
  make('just before the end', [guide('a', { endsAt: '2026-06-15T12:00:01Z' })], {}, ['a: show']),
  make('at the end', [guide('a', { endsAt: '2026-06-15T12:00:00Z' })], {}, ['a: end failed']),
  make('the highest priority first, then the order of the release', [guide('low', { priority: 1 }), a, b, guide('high', { priority: 99 })], {}, [
    'high: show',
    'a: show',
    'b: show',
    'low: show',
  ]),
  make('the limit goes to the highest priority', [a, guide('high', { priority: 99 })], {}, ['high: show', 'a: max_per_day waiting'], { maxPerDay: 1 }),
  make(
    'a guide that cannot show takes nothing from the limit',
    [guide('high', { priority: 99, trigger: { type: 'manual' } }), a],
    {},
    ['high: trigger waiting', 'a: show'],
    { maxPerDay: 1 },
  ),
  make('hours between guides', [a, b], {}, ['a: show', 'b: hours_between waiting'], { hoursBetween: 1 }),
  make('another guide 59 minutes ago', [a, b], { history: { b: seen('completed', 59 * MINUTE) } }, ['a: hours_between waiting', 'b: show'], {
    hoursBetween: 1,
  }),
  make('another guide an hour ago', [a], { history: { b: seen('completed', HOUR) } }, ['a: show'], { hoursBetween: 1 }),
  make('the most guides within 24 hours', [a], { history: { x: seen('dismissed', 23 * HOUR), y: seen('completed', HOUR) } }, ['a: max_per_day waiting'], {
    maxPerDay: 2,
  }),
  make('one of them longer ago', [a], { history: { x: seen('dismissed', 24 * HOUR), y: seen('completed', HOUR) } }, ['a: show'], { maxPerDay: 2 }),
  make(
    'a guide left open goes on, whatever the limits',
    [a],
    { history: { a: seen('started', 30 * MINUTE), b: seen('completed', 5 * MINUTE) } },
    ['a: show'],
    { maxPerDay: 1, hoursBetween: 1 },
  ),
  make(
    'a guide that goes on does not hold up the next one',
    [a, b],
    { history: { a: seen('started', 2 * HOUR) } },
    ['a: show', 'b: show'],
    { hoursBetween: 1 },
  ),
  make(
    'manual guides and the resource center neither count nor wait',
    [guide('tips', { trigger: { type: 'manual' } }), helpCenter, a],
    { history: { tips: seen('completed', MINUTE), help: seen('started', MINUTE) } },
    ['tips: trigger waiting', 'help: show', 'a: show'],
    { maxPerDay: 1, hoursBetween: 1 },
  ),
  make('the resource center shows when the limit is reached', [helpCenter], { history: { a: seen('completed', MINUTE) } }, ['help: show'], { maxPerDay: 1 }),
  make('a guide shown by a clock far ahead does not block', [a], { history: { b: seen('completed', -1000 * 24 * HOUR) } }, ['a: show'], {
    maxPerDay: 1,
    hoursBetween: 1,
  }),
  make(
    'a failed check is the reason before a waiting one',
    [guide('a', { startsAt: '2027-01-01T00:00:00Z', people: { match: 'all', rules: [isPro] }, trigger: { type: 'manual' } })],
    {},
    ['a: person failed'],
  ),
];
