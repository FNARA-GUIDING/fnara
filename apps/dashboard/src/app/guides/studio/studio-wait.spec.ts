import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { StudioSlot } from '@fnara/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Api } from '../../core/api/api';
import { ApiFailure } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { type Draft, GuideEditor } from '../guide-editor';
import { BUSY_MS, LAST_TRIES, LOOK_AGAIN_MS, LOOK_EVERY_MS, MAX_PAUSE_MS, StudioWait, WAIT_MS } from './studio-wait';

const slot: StudioSlot = { kind: 'step', stepId: 's', field: 'element' };

describe('StudioWait', () => {
  const calls: string[] = [];
  const draft = signal({} as Draft);
  const editor = {
    draft,
    guide: () => ({ id: 'g' }),
    conflict: signal(''),
    problem: signal(''),
    awaited: signal<StudioSlot | null>(null),
    picks: signal(0),
    watch: (slot: StudioSlot | null) => {
      editor.awaited.set(slot);
      editor.picks.set(0);
    },
    change: (change: (draft: Draft) => Draft) => draft.update(change),
    flush: async () => (calls.push(`save ${JSON.stringify((draft().content as { steps: unknown[] }).steps)}`), true),
    takePick: vi.fn(),
  };
  const api = { post: vi.fn(async () => (calls.push('link'), { url: 'https://app.example/#fnara-studio=t' })), get: vi.fn() };
  const tab = { closed: false, close: vi.fn(), opener: window as unknown, document: document.implementation.createHTMLDocument(), location: { replace: vi.fn() } };
  let opened: ReturnType<typeof vi.spyOn>;
  let studio: StudioWait;

  beforeEach(() => {
    vi.useFakeTimers();
    calls.length = 0;
    draft.set({ content: { steps: [{ id: 's' }] } } as unknown as Draft);
    opened = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    TestBed.configureTestingModule({
      providers: [StudioWait, { provide: GuideEditor, useValue: editor }, { provide: Api, useValue: api }, { provide: CurrentWorkspace, useValue: { apiPath: (path: string) => path } }],
    });
    studio = TestBed.inject(StudioWait);
  });
  afterEach(() => {
    studio.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
    api.get.mockReset();
  });

  it('opens the tab before anything is awaited, and saves the empty element of a new slot before the link', async () => {
    const done = studio.open(slot, 'https://app.example/');
    expect(opened).toHaveBeenCalledWith('', '_blank');
    expect(tab.opener).toBeNull();
    await done;
    expect(calls).toEqual(['save [{"id":"s","element":{"selectors":[],"grade":"missing"}}]', 'link']);
    expect(tab.location.replace).toHaveBeenCalledWith('https://app.example/#fnara-studio=t');
    expect(editor.awaited()).toEqual(slot);
  });

  it('stops when the guide is gone, and when the draft lost the slot', async () => {
    await studio.open(slot, 'https://app.example/');
    api.get.mockRejectedValue(new ApiFailure({ code: 'not_found', message: 'This guide does not exist.', fields: [] }));
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    expect(editor.awaited()).toBeNull();
    expect(studio.problem()).toBe('This guide does not exist.');

    await studio.open(slot, 'https://app.example/');
    draft.set({ content: { steps: [] } } as unknown as Draft);
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    expect(editor.awaited()).toBeNull();
    expect(studio.problem()).toContain('no longer asks');
  });

  it('looks more slowly after a pick', async () => {
    await studio.open(slot, 'https://app.example/');
    api.get.mockResolvedValue({ stage: 'draft' });
    editor.takePick.mockImplementation(async () => editor.picks.set(1));
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS - 1);
    expect(api.get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  const later = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((yes, no) => ([resolve, reject] = [yes, no]));
    return { promise, resolve, reject };
  };
  const link = { url: 'https://app.example/#fnara-studio=t' };
  const opening = () => studio.open(slot, 'https://app.example/');

  it('asks for no link when the page was left while it saved', async () => {
    const saving = later<boolean>();
    const flush = vi.spyOn(editor, 'flush').mockReturnValue(saving.promise);
    api.post.mockClear();
    const done = opening();
    TestBed.resetTestingModule();
    saving.resolve(true);
    await done;
    expect(flush).toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('opens nothing when the page was left while the link was made', async () => {
    const made = later<typeof link>();
    api.post.mockReturnValueOnce(made.promise);
    tab.location.replace.mockClear();
    const done = opening();
    await vi.advanceTimersByTimeAsync(0);
    TestBed.resetTestingModule();
    made.resolve(link);
    await done;
    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(editor.awaited()).toBeNull();
  });

  it('says it when the tab was closed before the link was there, and does not wait', async () => {
    tab.location.replace.mockClear();
    tab.closed = true;
    await opening();
    tab.closed = false;
    expect(studio.problem()).toContain('The tab was closed');
    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(editor.awaited()).toBeNull();
  });

  it('stops when the guide was archived', async () => {
    await opening();
    api.get.mockResolvedValue({ stage: 'archived' });
    editor.takePick.mockClear();
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    expect(studio.problem()).toContain('archived');
    expect(editor.awaited()).toBeNull();
    expect(editor.takePick).not.toHaveBeenCalled();
  });

  it.each(['answer', 'error'])('drops an %s that arrives after “Stop waiting”', async (what) => {
    await opening();
    const asked = later<unknown>();
    api.get.mockReturnValue(asked.promise);
    editor.takePick.mockClear();
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    studio.stop();
    if (what === 'answer') asked.resolve({ stage: 'draft' });
    else asked.reject(new ApiFailure({ code: 'unreachable', message: 'Away.', fields: [] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.takePick).not.toHaveBeenCalled();
    expect(studio.unreachable()).toBe('');
  });

  it('looks once more when the time is over, as after a sleep, and then stops', async () => {
    await opening();
    api.get.mockResolvedValue({ stage: 'draft' });
    editor.takePick.mockClear().mockImplementation(async () => undefined);
    vi.setSystemTime(Date.now() + WAIT_MS + 1);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.takePick).toHaveBeenCalledTimes(1);
    expect(editor.awaited()).toBeNull();
    expect(studio.problem()).toContain('session is over');
  });

  const away = () => new ApiFailure({ code: 'unreachable', message: 'Away.', fields: [] });
  const busy = () => new ApiFailure({ code: 'too_many_requests', message: 'Busy.', fields: [] });
  /** The computer slept past the time, and the person comes back. */
  const wake = async () => {
    vi.setSystemTime(Date.now() + WAIT_MS + 1);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
  };

  it('does not let a last look that is under way end a new session', async () => {
    await opening();
    const asked = later<unknown>();
    api.get.mockReturnValue(asked.promise);
    editor.takePick.mockImplementation(async () => undefined);
    await wake();
    await opening();
    asked.resolve({ stage: 'draft' });
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.awaited()).toEqual(slot);
    expect(studio.problem()).toBe('');
  });

  it.each([
    ['cannot reach the server', away, LOOK_AGAIN_MS],
    ['is told to wait', busy, BUSY_MS],
  ])('tries the last look again when it %s', async (_, failure, pause) => {
    await opening();
    api.get.mockRejectedValueOnce(failure()).mockResolvedValue({ stage: 'draft' });
    editor.takePick.mockClear().mockImplementation(async () => undefined);
    await wake();
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(pause - 1);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(editor.awaited()).toEqual(slot);
    await vi.advanceTimersByTimeAsync(1);
    expect(editor.takePick).toHaveBeenCalledTimes(1);
    expect(editor.awaited()).toBeNull();
  });

  it('gives up after a few last looks that do not get through', async () => {
    await opening();
    api.get.mockRejectedValue(away());
    await wake();
    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS * LAST_TRIES * 3);
    expect(api.get).toHaveBeenCalledTimes(LAST_TRIES);
    expect(editor.awaited()).toBeNull();
    expect(studio.problem()).toContain('session is over');
  });

  it('has all its last tries again in a new session', async () => {
    await opening();
    api.get.mockRejectedValue(away());
    await wake();
    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS * LAST_TRIES);
    expect(editor.awaited()).toBeNull();
    await opening();
    api.get.mockClear().mockRejectedValueOnce(away()).mockResolvedValue({ stage: 'draft' });
    editor.takePick.mockClear().mockImplementation(async () => undefined);
    await wake();
    await vi.advanceTimersByTimeAsync(LOOK_AGAIN_MS);
    expect(editor.takePick).toHaveBeenCalledTimes(1);
  });

  it('is not held up for longer than a few minutes, whatever the answer asks', async () => {
    await opening();
    api.get.mockRejectedValueOnce(new ApiFailure({ code: 'too_many_requests', message: 'Busy.', fields: [] }, 86_400)).mockResolvedValue({ stage: 'draft' });
    editor.takePick.mockImplementation(async () => undefined);
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS + MAX_PAUSE_MS);
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('does not ask while the page is hidden, and looks at once when it is shown again', async () => {
    await opening();
    api.get.mockResolvedValue({ stage: 'draft' });
    editor.takePick.mockImplementation(async () => undefined);
    const shown = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS * 5);
    expect(api.get).not.toHaveBeenCalled();
    shown.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['as long as it says', 30, 30_000],
    ['a minute when it does not say', undefined, BUSY_MS],
  ])('after “too many requests” waits %s, also on the focus', async (_, retryAfter, pause) => {
    await opening();
    api.get.mockRejectedValueOnce(new ApiFailure({ code: 'too_many_requests', message: 'Too many.', fields: [] }, retryAfter)).mockResolvedValue({ stage: 'draft' });
    editor.takePick.mockImplementation(async () => undefined);
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(pause - 1);
    expect(api.get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('does not ask twice at the same time', async () => {
    await studio.open(slot, 'https://app.example/');
    api.get.mockReturnValue(new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS * 3);
    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
