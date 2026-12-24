import type { Targeting } from '@fnara/contracts';
import { summary } from './summary';

const everyone: Targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'until', delaySeconds: 0, priority: 50 };
const css = (value: string) => ({ selectors: [{ kind: 'css' as const, value }], grade: 'fragile' as const });

describe('the rules in plain words', () => {
  it('are short without rules', () => {
    expect(summary('tour', everyone)).toEqual(['Everyone can see it on every page.', 'It starts when the page opens.', 'It comes back on later visits until they finish it.']);
  });

  it('keep what belongs together in brackets', () => {
    const [who] = summary('tour', {
      ...everyone,
      people: { match: 'any', rules: [{ trait: 'plan', op: 'is', value: 'pro' }, { trait: 'seats', op: 'greater_than', value: 3 }] },
      pages: [{ op: 'path_is', value: '/a', join: 'and' }, { op: 'has_param', value: 'new', join: 'and' }, { op: 'path_starts_with', value: '/b', join: 'or' }],
    });
    expect(who).toBe('Users whose plan is “pro” or seats is more than 3 can see it on pages where the (path is /a and address has the parameter new) or path starts with /b.');
  });

  it('show where something is still missing', () => {
    const [who, starts] = summary('tour', { ...everyone, pages: [{ op: 'path_is', value: '', join: 'and' }], people: { match: 'all', rules: [{ trait: '', op: 'is_set' }] }, trigger: { type: 'event', name: '' } });
    expect(who).toBe('Users whose … is set can see it on pages where the path is ….');
    expect(starts).toBe('It starts when your site sends “…”.');
  });

  it('say what starts it, and after how long', () => {
    const starts = (trigger: Targeting['trigger'], delaySeconds = 0) => summary('tour', { ...everyone, trigger, delaySeconds })[1];
    expect(starts({ type: 'event', name: 'trip_saved' }, 1)).toBe('It starts when your site sends “trip_saved”, after 1 second.');
    expect(starts({ type: 'click', element: css('#new') })).toBe('It starts when they click the element #new.');
    expect(starts({ type: 'element', element: { selectors: [], grade: 'missing' } })).toContain('you still have to choose');
    expect(starts({ type: 'manual' }, 5)).not.toContain('seconds');
    expect(summary('tour', { ...everyone, trigger: { type: 'manual' } })).toHaveLength(2);
  });

  it('give the dates with their zone', () => expect(summary('tour', { ...everyone, endsAt: '2026-07-01T10:30:00Z' }).at(-1)).toMatch(/^It is live until .+2026.+ \(.+GMT.*\)\.$/));

  it('leave out what a resource center does not have', () => expect(summary('resource_center', everyone)).toHaveLength(1));
});
