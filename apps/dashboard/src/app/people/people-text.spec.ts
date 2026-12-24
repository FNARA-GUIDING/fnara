import type { PersonGuide, PersonRule } from '@fnara/contracts';
import { startRow, toRow, toRule } from './people-filter/filter-row';
import { activityText } from './person-page/activity-text';
import { answerText } from './person-page/answer-text';
import { progressText } from './person-page/progress-text';
import { personName, personNote } from './person-name';
import { personRuleText } from './rule-text';
import { ago } from './time';

describe('the words about people', () => {
  it('names somebody like the search box does', () => {
    const person = { type: 'known' as const, externalId: 'u-1', traits: { name: 'Omar', email: 'omar@example.com' } };
    expect([personName(person), personNote(person)]).toEqual(['Omar', 'omar@example.com']);
    const noName = { ...person, traits: { name: '', email: 'omar@example.com' } };
    expect([personName(noName), personNote(noName)]).toEqual(['omar@example.com', undefined]);
    const onlyId = { ...person, traits: { name: null } };
    expect([personName(onlyId), personNote(onlyId)]).toEqual(['u-1', undefined]);
    const visitor = { type: 'anonymous' as const, externalId: '1a2b3c4d-0000', traits: {} };
    expect([personName(visitor), personNote(visitor)]).toEqual(['Visitor 1a2b3c4d', 'Not signed in']);
  });

  it('says how long ago', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    expect(['2026-12-24T11:59:30Z', '2026-12-24T12:05:00Z', '2026-12-24T09:30:00Z', '2026-12-23T11:00:00Z'].map((time) => ago(time, now))).toEqual(['just now', 'just now', '2 hours ago', 'yesterday']);
  });

  it('says what a rule asks', () => {
    const rules: PersonRule[] = [
      { trait: 'plan', op: 'is', value: 'pro' },
      { trait: 'beta', op: 'is_not', value: true },
      { trait: 'seats', op: 'greater_than', value: 3 },
      { trait: 'signedUp', op: 'less_than', value: '2026-12-01' },
      { trait: 'role', op: 'is_not_set' },
    ];
    expect(rules.map(personRuleText)).toEqual(['plan is “pro”', 'beta is not yes', 'seats is more than 3', 'signedUp is before 2026-12-01', 'role is not set']);
  });

  it('makes rules of what was typed, and refuses what the API would', () => {
    expect(toRule({ trait: 'seats', op: 'is', value: '0' }, 'number')).toEqual({ trait: 'seats', op: 'is', value: 0 });
    expect(toRule({ trait: 'beta', op: 'is', value: 'false' }, 'boolean')).toEqual({ trait: 'beta', op: 'is', value: false });
    expect(toRule({ trait: 'plan', op: 'is_set', value: 'left over' }, 'text')).toEqual({ trait: 'plan', op: 'is_set' });
    expect(toRule({ trait: 'plan', op: 'contains', value: '  ' }, 'text')).toBeUndefined();
    expect(toRule({ trait: 'seats', op: 'less_than', value: '1e999' }, 'number')).toBeUndefined();
    expect(toRule({ trait: 'signedUp', op: 'less_than', value: '2026-02-30' }, 'date')).toBeUndefined();
    const rule: PersonRule = { trait: 'signedUp', op: 'greater_than', value: '2026-12-01' };
    expect(toRule(toRow(rule), 'date')).toEqual(rule);
    expect(startRow({ name: 'signedUp', type: 'date' }).op).toBe('greater_than');
  });

  it('writes answers in words', () => {
    const base = { id: 'q', title: 'Q', required: false };
    const options = [{ id: 'a', label: 'Fast' }, { id: 'b', label: 'Cheap' }];
    expect(answerText({ question: { ...base, type: 'nps' }, answer: 0 })).toBe('0 of 10');
    expect(answerText({ question: { ...base, type: 'rating', points: 5 }, answer: 4 })).toBe('4 of 5');
    expect(answerText({ question: { ...base, type: 'multiple_choice', options }, answer: ['b', 'gone'] })).toBe('Cheap, An option that was deleted');
    expect(answerText({ question: { ...base, type: 'single_choice', options }, answer: 'a' })).toBe('Fast');
    expect(answerText({ question: null, answer: ['x', 'y'] })).toBe('2 chosen');
  });

  it('says what they did with a guide', () => {
    const progress: PersonGuide['progress'] = { state: 'started', stepId: null, completedItems: ['a'], timesShown: 2, firstShownAt: new Date().toISOString(), lastShownAt: new Date().toISOString(), completedAt: null };
    expect(progressText({ type: 'tour', progress: null })).toBe('Not seen yet');
    expect(progressText({ type: 'checklist', progress })).toBe('Started, last seen just now, seen 2 times, 1 item done');
    expect(progressText({ type: 'tour', progress: { ...progress, state: 'completed', timesShown: 1 } })).toBe('Completed just now, seen once');
    expect(activityText({ type: 'custom', item: null, name: 'invoice_sent' })).toBe('Your site sent “invoice_sent”');
    expect(activityText({ type: 'guide_completed', item: null, name: null })).toBe('Completed a guide that was deleted');
  });
});
