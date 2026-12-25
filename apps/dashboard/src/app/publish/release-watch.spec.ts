import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Api } from '../core/api/api';
import { ApiFailure } from '../core/api/api-failure';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { ReleaseWatch } from './release-watch';

describe('ReleaseWatch', () => {
  let hidden = false;
  const get = vi.fn(async () => ({ pointerUrl: '', releases: [{ number: 1, state: 'building', error: null }] }));
  const see = (visible: boolean) => {
    hidden = !visible;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    hidden = false;
    get.mockClear();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    TestBed.configureTestingModule({
      providers: [ReleaseWatch, { provide: Api, useValue: { get } }, { provide: CurrentWorkspace, useValue: { apiPath: (path: string) => path } }],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (document as { hidden?: boolean }).hidden;
  });

  it('does not ask while the tab is hidden, and asks at once when it is seen again, however long that took', async () => {
    const watch = TestBed.inject(ReleaseWatch);
    await watch.refresh();
    see(false);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(get).toHaveBeenCalledTimes(1);
    see(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(get).toHaveBeenCalledTimes(2);
    expect(watch.stopped()).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('gives every question a time limit, and asks again when the first one got no answer', async () => {
    get.mockRejectedValueOnce(new ApiFailure({ code: 'unreachable', message: 'No.', fields: [] }));
    const watch = TestBed.inject(ReleaseWatch);
    await watch.refresh();
    expect(get).toHaveBeenCalledWith('/releases', { timeout: 15_000 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(get).toHaveBeenCalledTimes(2);
    expect(watch.problem()).toBe('');
  });

  it('gives up after it has asked for long enough', async () => {
    const watch = TestBed.inject(ReleaseWatch);
    await watch.refresh();
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(watch.stopped()).toBe(true);
    const asked = get.mock.calls.length;
    see(false);
    see(true);
    expect(get).toHaveBeenCalledTimes(asked);
  });
});
