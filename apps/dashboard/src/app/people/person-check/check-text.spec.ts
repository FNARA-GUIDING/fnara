import type { PersonCheck, PersonCheckItem } from '@fnara/contracts';
import { dateTime } from '../time';
import { checkLines, verdict } from './check-text';

const at = '2026-12-01T10:00:00.000Z';
const check = (item: PersonCheckItem, rest: Partial<PersonCheck> = {}): PersonCheck => ({
  guide: { id: 'g', name: 'Welcome', type: 'tour', stage: 'published' },
  result: item.result,
  checks: [item],
  first: [],
  lastEventAt: null,
  ...rest,
});
const line = (item: PersonCheckItem, rest?: Partial<PersonCheck>, hasUrl = false) => checkLines(check(item, rest), hasUrl)[0]!;

describe('the person check in words', () => {
  it('gives the verdict', () => {
    const guide = check({ type: 'live', result: 'passed', stage: 'published' }).guide;
    expect(verdict({ result: 'passed', guide }, 'Omar')).toBe('Omar would see “Welcome” now.');
    expect(verdict({ result: 'failed', guide }, 'Omar')).toBe('Omar does not see “Welcome”.');
  });

  it('says why a guide is not on the site', () => {
    const text = (result: PersonCheckItem['result'], stage: 'draft' | 'paused' | 'published' | 'archived') => line({ type: 'live', result, stage }).text;
    expect(text('failed', 'draft')).toContain('It is a draft.');
    expect(text('failed', 'paused')).toBe('It is paused.');
    expect(text('waiting', 'published')).toContain('on its way');
    expect(text('passed', 'paused')).toContain('still has it');
  });

  it('shows the value that decided a rule', () => {
    const rule = { trait: 'plan', op: 'is', value: 'pro' } as const;
    const failed = { rule, passed: false, value: null };
    const passed = { rule: { trait: 'role', op: 'is_set' } as const, passed: true, value: 'admin' };
    const all = line({ type: 'person', result: 'failed', rules: [failed, passed] });
    expect(all.text).toBe('They have to match all of these rules.');
    expect(all.rules).toEqual([
      { passed: false, text: 'plan is “pro”', value: 'not set' },
      { passed: true, text: 'role is set', value: '“admin”' },
    ]);
    expect(line({ type: 'person', result: 'passed', rules: [failed, passed] }).text).toBe('They match. One of these rules is enough.');
    expect(line({ type: 'person', result: 'passed', rules: [] }).text).toBe('It is for everyone.');
  });

  it('does not call a page rule failed when no page was given', () => {
    const rules = [
      { rule: { op: 'path_is', value: '/billing', join: 'and' } as const, passed: false },
      { rule: { op: 'has_param', value: 'beta', join: 'or' } as const, passed: false },
    ];
    const item: PersonCheckItem = { type: 'page', result: 'waiting', rules };
    expect(line(item).rules).toEqual([
      { passed: null, text: 'Path is /billing' },
      { passed: null, text: 'or address has the parameter beta' },
    ]);
    expect(line(item).text).toContain('Write the address');
    expect(line(item, {}, true)).toMatchObject({ text: 'It does not show on this page.', rules: [{ passed: false }, { passed: false }] });
  });

  it('tells what happened before', () => {
    const time = Date.parse(at);
    const text = (result: PersonCheckItem['result'], state: 'started' | 'completed' | 'dismissed') => line({ type: 'repeat', result, history: { state, shownAt: time, endedAt: time } }).text;
    expect(text('failed', 'completed')).toBe(`They completed it on ${dateTime(at)}, so it does not come back.`);
    expect(text('failed', 'dismissed')).toContain('shows only once');
    expect(text('waiting', 'dismissed')).toContain('in this visit');
    expect(text('passed', 'started')).toContain('it goes on');
    expect(line({ type: 'repeat', result: 'passed' }).text).toBe('They have not seen it yet.');
  });

  it('names the guides that come first, and the last event', () => {
    const first = [{ id: 'b', name: 'News' }];
    expect(line({ type: 'max_per_day', result: 'waiting', shown: 1 }, { first }).text).toBe('The limit is reached. 1 other guide counts in the last 24 hours. These come first: “News”.');
    expect(line({ type: 'hours_between', result: 'waiting', lastAt: Date.now() }, { first }).text).toBe('It is too soon after another guide. These come first: “News”.');
    const trigger = { type: 'trigger', result: 'waiting', trigger: { type: 'event', name: 'paid' } } as const;
    expect(line(trigger).text).toContain('That has not happened for this user.');
    expect(line(trigger, { lastEventAt: at }).text).toContain(dateTime(at));
  });
});
