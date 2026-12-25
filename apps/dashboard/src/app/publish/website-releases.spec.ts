import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Api } from '../core/api/api';
import { ApiFailure } from '../core/api/api-failure';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { ReleaseWatch } from './release-watch';
import { WebsiteReleases } from './website-releases';

const releases = (state: string, number = 1) => ({
  pointerUrl: '',
  releases: [{ number, state, isLive: false, requestedAt: '2026-01-01T00:00:00Z', requestedBy: null, finishedAt: null, error: null }],
});
const unreachable = new ApiFailure({ code: 'unreachable', message: 'No answer.', fields: [] });

describe('WebsiteReleases', () => {
  const get = vi.fn(async () => releases('ready'));
  const post = vi.fn(async (): Promise<unknown> => ({}));

  beforeEach(() => {
    vi.useFakeTimers();
    get.mockReset().mockResolvedValue(releases('ready'));
    post.mockReset();
    TestBed.configureTestingModule({
      providers: [ReleaseWatch, { provide: Api, useValue: { get, post } }, { provide: CurrentWorkspace, useValue: { apiPath: (path: string) => path } }],
    });
  });
  afterEach(() => void vi.useRealTimers());

  async function show() {
    const fixture = TestBed.createComponent(WebsiteReleases);
    fixture.autoDetectChanges();
    const watch = TestBed.inject(ReleaseWatch);
    await watch.refresh();
    const element = fixture.nativeElement as HTMLElement;
    // And a little more, in which the page is drawn.
    const later = async (time = 0) => {
      await vi.advanceTimersByTimeAsync(time);
      await vi.advanceTimersByTimeAsync(100);
    };
    await later();
    const button = (name: string) => [...element.querySelectorAll('button')].find((one) => one.textContent.trim() === name);
    return { watch, later, button, heading: element.querySelector('h3'), text: () => element.textContent };
  }

  it('gives "Try again" on a failed release a time limit, and looks again when it fails', async () => {
    get.mockResolvedValue(releases('failed'));
    post.mockRejectedValue(unreachable);
    const { button, later } = await show();
    get.mockClear();
    button('Try again')!.click();
    await later();
    expect(post).toHaveBeenCalledWith('/releases', undefined, { timeout: 15_000 });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('says that it is trying, and leaves the focus where the person went meanwhile', async () => {
    get.mockResolvedValue(releases('failed'));
    let answer = () => {};
    post.mockReturnValue(new Promise<void>((done) => (answer = done)));
    const { button, later } = await show();
    button('Try again')!.focus();
    button('Try again')!.click();
    await later();
    expect(button('Trying…')).toBeDefined();
    const elsewhere = document.body.appendChild(document.createElement('input'));
    elsewhere.focus();
    get.mockResolvedValue(releases('queued', 2));
    answer();
    await later();
    expect(button('Trying…')).toBeUndefined();
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('forgets why a press did not work when a newer release arrives', async () => {
    // A new object each time, as from the server.
    get.mockImplementation(async () => releases('failed'));
    post.mockRejectedValue(unreachable);
    const { watch, button, later, text } = await show();
    button('Try again')!.click();
    await later();
    expect(text()).toContain('No answer.');
    get.mockImplementation(async () => releases('failed', 2));
    await watch.refresh();
    await later();
    expect(text()).toContain('Release 2 failed.');
    expect(text()).not.toContain('No answer.');
  });

  it('keeps the focus in the panel when an automatic retry takes the button away', async () => {
    get.mockRejectedValueOnce(unreachable);
    const { button, heading, later } = await show();
    button('Try again')!.focus();
    await later(2000);
    expect(button('Try again')).toBeUndefined();
    expect(document.activeElement).toBe(heading);
  });

  it('does not take the focus when the button did not have it', async () => {
    get.mockRejectedValueOnce(unreachable);
    const { button, later } = await show();
    expect(document.activeElement).toBe(document.body);
    await later(2000);
    expect(button('Try again')).toBeUndefined();
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps the focus in the panel after "Check again"', async () => {
    get.mockResolvedValue(releases('building'));
    const { button, heading, later } = await show();
    await later(30 * 60_000);
    button('Check again')!.focus();
    button('Check again')!.click();
    await later();
    expect(button('Check again')).toBeUndefined();
    expect(document.activeElement).toBe(heading);
  });
});
