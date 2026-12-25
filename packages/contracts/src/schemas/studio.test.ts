import { describe, expect, it } from 'vitest';
import { newStudioLinkSchema, setStudioElementSchema, startStudioSchema, studioSlotSchema } from './studio.js';

const slot = { kind: 'trigger' };
const element = { selectors: [{ kind: 'testid', value: 'save' }], grade: 'stable' };
const set = (part: object) => setStudioElementSchema.safeParse({ projectKey: 'pk_a', session: 's', element: { ...element, ...part } }).success;

describe('a studio link', () => {
  it('takes an http(s) address without a user name', () => {
    const takes = (pageUrl: string) => newStudioLinkSchema.safeParse({ pageUrl, slot }).success;
    for (const address of ['https://app.example.com/a?b=1#/c', 'http://localhost:4200']) expect(takes(address), address).toBe(true);
    for (const address of [
      'https://app.example.com@evil.example', 'https://kim:secret@app.example.com', 'https://@app.example.com', 'javascript:alert(1)',
      'data:text/html,x', 'blob:https://app.example.com/1', 'file:///etc/passwd', 'ftp://app.example.com', '//app.example.com', 'app.example.com',
      'https:\\\\app.example.com', `https://app.example.com/${'a'.repeat(2000)}`,
    ]) expect(takes(address), address).toBe(false);
  });

  it('names one slot', () => {
    for (const good of [slot, { kind: 'step', stepId: 'a', field: 'reveal' }, { kind: 'hotspot', hotspotId: 'a' }, { kind: 'item', itemId: 'a' }]) {
      expect(studioSlotSchema.safeParse(good).success).toBe(true);
    }
    for (const bad of [{ kind: 'step', stepId: 'a', field: 'blocks' }, { kind: 'step', field: 'element' }, { kind: 'trigger', stepId: 'a' }, { kind: 'guide' }]) {
      expect(studioSlotSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('what a studio sends', () => {
  it('saves no element that was not found, and no extra fields', () => {
    expect(set({})).toBe(true);
    expect(set({ grade: 'fragile' })).toBe(true);
    expect(set({ grade: 'missing' })).toBe(false);
    expect(set({ selectors: [] })).toBe(false);
    expect(set({ html: '<b>' })).toBe(false);
  });

  it('limits only the length of a token, so that every wrong one is answered alike', () => {
    for (const token of ['', 'x', '!'.repeat(200)]) expect(startStudioSchema.safeParse({ projectKey: 'pk_a', token }).success).toBe(true);
    expect(startStudioSchema.safeParse({ projectKey: 'pk_a', token: 'x'.repeat(201) }).success).toBe(false);
  });
});
