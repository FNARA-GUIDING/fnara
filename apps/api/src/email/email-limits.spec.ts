import { EmailLimits } from './email-limits.js';

describe('EmailLimits', () => {
  afterEach(() => void vi.useRealTimers());

  it('limits what one account sends, and what one address gets from everyone', () => {
    const limits = new EmailLimits({ sender: 2, recipient: 2 });
    expect(limits.allow('a', 'one@example.com')).toBe(true);
    expect(limits.allow('b', 'one@example.com')).toBe(true);
    expect(limits.allow('c', 'one@example.com')).toBe(false);
    expect(limits.allow('a', 'two@example.com')).toBe(true);
    expect(limits.allow('a', 'three@example.com')).toBe(false);
    // What was refused did not count.
    expect(limits.allow('c', 'two@example.com')).toBe(true);
    expect(limits.allow('c', 'three@example.com')).toBe(true);
  });

  it('starts again after an hour', () => {
    vi.useFakeTimers();
    const limits = new EmailLimits({ sender: 1, recipient: 1 });
    expect(limits.allow('a', 'one@example.com')).toBe(true);
    vi.advanceTimersByTime(3_599_000);
    expect(limits.allow('a', 'one@example.com')).toBe(false);
    vi.advanceTimersByTime(1_000);
    expect(limits.allow('a', 'one@example.com')).toBe(true);
  });
});
