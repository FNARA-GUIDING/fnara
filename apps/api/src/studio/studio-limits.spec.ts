import { StudioLimits } from './studio-limits.js';

afterEach(() => void vi.useRealTimers());

describe('the limits of the studio', () => {
  it('counts links per account for 10 minutes', () => {
    vi.useFakeTimers();
    const limits = new StudioLimits({ links: 2, failedStarts: 1 });
    expect([limits.allowLink('a'), limits.allowLink('a'), limits.allowLink('a'), limits.allowLink('b')]).toEqual([true, true, false, true]);
    vi.advanceTimersByTime(10 * 60_000);
    expect(limits.allowLink('a')).toBe(true);
  });

  it('counts only the starts that failed, for a minute', () => {
    vi.useFakeTimers();
    const limits = new StudioLimits({ links: 1, failedStarts: 2 });
    for (let i = 0; i < 5; i++) {
      expect(limits.allowStart('x')).toBe(true);
      limits.startWorked('x');
    }
    expect([limits.allowStart('x'), limits.allowStart('x'), limits.allowStart('x'), limits.allowStart('y')]).toEqual([true, true, false, true]);
    vi.advanceTimersByTime(60_000);
    expect(limits.allowStart('x')).toBe(true);
  });
});
