import { Remembered } from './remembered.js';

describe('Remembered', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** Each load waits until the test answers it. */
  function start() {
    const loads: PromiseWithResolvers<string>[] = [];
    const remembered = new Remembered(() => {
      const load = Promise.withResolvers<string>();
      loads.push(load);
      return load.promise;
    });
    return { loads, get: () => remembered.get('a'), forget: () => remembered.forget() };
  }

  it('fetches a new value on the side, without making anyone wait', async () => {
    const { loads, get } = start();
    void get();
    loads[0]!.resolve('old');
    vi.advanceTimersByTime(20_000);
    expect(await get()).toBe('old');
    expect([await get(), loads.length]).toEqual(['old', 2]);
    loads[1]!.resolve('new');
    await vi.advanceTimersByTimeAsync(0);
    expect(await get()).toBe('new');
    // Counted from the second load.
    vi.advanceTimersByTime(29_000);
    expect(await get()).toBe('new');
  });

  it('never gives a value older than half a minute, and tries again after an error', async () => {
    const { loads, get } = start();
    void get();
    loads[0]!.resolve('old');
    vi.advanceTimersByTime(20_000);
    await get();
    loads[1]!.reject(new Error('down'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect([await get(), loads.length]).toEqual(['old', 3]);
    vi.advanceTimersByTime(10_000);
    const late = get();
    loads[3]!.resolve('new');
    expect(await late).toBe('new');
  });

  it('does not bring back what was forgotten during a load', async () => {
    const { loads, get, forget } = start();
    void get();
    loads[0]!.resolve('old');
    vi.advanceTimersByTime(20_000);
    await get();
    forget();
    loads[1]!.resolve('also old');
    await vi.advanceTimersByTimeAsync(0);
    const next = get();
    loads[2]!.resolve('new');
    expect(await next).toBe('new');
  });
});
