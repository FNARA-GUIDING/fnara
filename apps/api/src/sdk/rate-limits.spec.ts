import { network, RateLimits } from './rate-limits.js';

const person = (id: string) => ({ type: 'anonymous', id });

describe('RateLimits', () => {
  afterEach(() => void vi.useRealTimers());

  it('limits a person, an address and a project, each on its own', () => {
    const limits = new RateLimits({ person: 1, address: 2, key: 3 });
    expect(limits.allow('a', '1.1.1.1', person('one'))).toBe(true);
    expect(limits.allow('a', '1.1.1.1', person('one'))).toBe(false);
    expect(limits.allow('a', '1.1.1.1', person('two'))).toBe(true);
    expect(limits.allow('a', '1.1.1.1', person('three'))).toBe(false);
    expect(limits.allow('a', '2.2.2.2', person('four'))).toBe(true);
    expect(limits.allow('a', '3.3.3.3', person('five'))).toBe(false);
    // Another project, also with the same address and person.
    expect(limits.allow('b', '1.1.1.1', person('one'))).toBe(true);
  });

  it('counts a request whose person cannot be read', () => {
    const limits = new RateLimits({ person: 9, address: 1, key: 9 });
    expect(limits.allow('a', '1.1.1.1', { type: 'anonymous', id: {} })).toBe(true);
    expect(limits.allow('a', '1.1.1.1', undefined)).toBe(false);
  });

  it('starts again after a minute', () => {
    vi.useFakeTimers();
    const limits = new RateLimits({ person: 9, address: 9, key: 1 });
    expect(limits.allow('a', '1.1.1.1', undefined)).toBe(true);
    vi.advanceTimersByTime(59_000);
    expect(limits.allow('a', '1.1.1.1', undefined)).toBe(false);
    vi.advanceTimersByTime(1_000);
    expect(limits.allow('a', '1.1.1.1', undefined)).toBe(true);
  });
});

describe('network', () => {
  it.each([
    ['1.2.3.4', '1.2.3.4'],
    ['::ffff:1.2.3.4', '1.2.3.4'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
    ['2001:db8:1:2::9', '2001:db8:1:2'],
    ['2001:db8::9', '2001:db8:0:0'],
    ['::1', '0:0:0:0'],
  ])('%s counts as %s', (address, expected) => expect(network(address)).toBe(expected));
});
