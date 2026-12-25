import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { StudioSlot } from '@fnara/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Api } from '../../core/api/api';
import { ApiFailure } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { type Draft, GuideEditor } from '../guide-editor';
import { LOOK_AGAIN_MS, LOOK_EVERY_MS, StudioWait } from './studio-wait';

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

  it('does not ask twice at the same time', async () => {
    await studio.open(slot, 'https://app.example/');
    api.get.mockReturnValue(new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(LOOK_EVERY_MS * 3);
    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
