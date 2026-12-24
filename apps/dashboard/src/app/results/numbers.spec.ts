import { change, completion, people, percentText, percentage } from './numbers';

describe('numbers of results', () => {
  it('says how much more or less than before', () => {
    expect(change({ now: 108, before: 100 })).toEqual({ note: '8% more than before', trend: 'up' });
    expect(change({ now: 50, before: 100 })).toEqual({ note: '50% less than before', trend: 'down' });
    expect(change({ now: 1001, before: 1000 })).toEqual({ note: 'About the same as before' });
    expect(change({ now: 0, before: 0 })).toEqual({ note: 'Same as before' });
    expect(change({ now: 5, before: 0 })).toEqual({ note: 'None before' });
  });

  it('compares completion in points', () => {
    expect(completion({ now: 48, before: 50 }, { now: 100, before: 100 })).toEqual({ value: '48%', note: '2 points less than before', trend: 'down' });
    expect(completion({ now: 51, before: 50 }, { now: 100, before: 100 })).toEqual({ value: '51%', note: '1 point more than before', trend: 'up' });
    expect(completion({ now: 1, before: 0 }, { now: 2, before: 0 })).toEqual({ value: '50%', note: 'No data before' });
    expect(completion({ now: 0, before: 0 }, { now: 0, before: 9 })).toEqual({ value: 'None' });
  });

  it('never goes over 100%, and does not round somebody to nobody', () => {
    expect(percentage(3, 2)).toBe(100);
    expect(percentText(percentage(1, 1000))).toBe('Under 1%');
    expect(percentText(0)).toBe('0%');
    expect([people(1), people(1200)]).toEqual(['1 person', '1,200 people']);
  });
});
