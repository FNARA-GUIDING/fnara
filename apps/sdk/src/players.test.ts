import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let loadPlayer: typeof import('./players.js').loadPlayer;
let loadPanel: typeof import('./players.js').loadPanel;
const scripts = () => [...document.head.querySelectorAll('script')];

beforeEach(async () => {
  vi.resetModules();
  ({ loadPlayer, loadPanel } = await import('./players.js'));
});
afterEach(() => {
  document.head.innerHTML = '';
  globalThis.FnaraParts = undefined;
});

describe('loadPlayer', () => {
  it.each([
    ['tour', 'fnara-tour.js'],
    ['survey', 'fnara-survey.js'],
    ['announcement', 'fnara-announcement.js'],
    ['checklist', 'fnara-checklist.js'],
    ['hotspot', 'fnara-hotspot.js'],
    ['resource_center', 'fnara-resource-center.js'],
  ] as const)('loads the file of a %s when it is needed, once', async (type, file) => {
    const both = [loadPlayer(type, 'https://cdn.example.com/v1'), loadPlayer(type, 'https://cdn.example.com/v1/')];
    expect(scripts().map((s) => s.src)).toEqual([`https://cdn.example.com/v1/${file}`]);

    const play = () => undefined;
    globalThis.FnaraParts = { [type]: { play } };
    scripts()[0]!.dispatchEvent(new Event('load'));
    expect(await Promise.all(both)).toEqual([play, play]);
    expect(await loadPlayer(type, 'https://cdn.example.com/v1')).toBe(play);
    expect(scripts()).toHaveLength(1);
  });

  it('loads the panel of the resource center from a file of its own', async () => {
    const panel = loadPanel('/fnara');
    expect(scripts().map((s) => new URL(s.src).pathname)).toEqual(['/fnara/fnara-resource-panel.js']);
    const createPanel = vi.fn();
    globalThis.FnaraParts = { resource_panel: { createPanel } };
    scripts()[0]!.dispatchEvent(new Event('load'));
    expect(await panel).toBe(createPanel);
  });

  it('loads nothing for a type from a newer release', async () => {
    expect(await loadPlayer('hologram' as never, '/fnara')).toBeUndefined();
    expect(scripts()).toHaveLength(0);
  });

  it('tries again after a file failed', async () => {
    const first = loadPlayer('survey', '/fnara');
    scripts()[0]!.dispatchEvent(new Event('error'));
    await expect(first).rejects.toThrow();
    expect(scripts()).toHaveLength(0);
    void loadPlayer('survey', '/fnara');
    expect(scripts()).toHaveLength(1);
  });

  it('requests nothing when it does not know where the files are', async () => {
    expect(await loadPlayer('survey')).toBeUndefined();
    expect(scripts()).toHaveLength(0);
  });
});
