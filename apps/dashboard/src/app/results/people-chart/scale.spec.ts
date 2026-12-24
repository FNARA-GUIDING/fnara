import { ticks } from './scale';

describe('the numbers beside a chart', () => {
  it('are round, whole, and reach the highest value', () => {
    expect(ticks(0)).toEqual([0, 1]);
    expect(ticks(3)).toEqual([0, 1, 2, 3]);
    expect(ticks(10)).toEqual([0, 5, 10]);
    expect(ticks(87)).toEqual([0, 50, 100]);
    expect(ticks(4848)).toEqual([0, 2000, 4000, 6000]);
    for (let highest = 1; highest < 3000; highest += 7) {
      const all = ticks(highest);
      expect(all.at(-1)).toBeGreaterThanOrEqual(highest);
      expect(all.length).toBeLessThanOrEqual(5);
      expect(all.every(Number.isInteger)).toBe(true);
    }
  });
});
