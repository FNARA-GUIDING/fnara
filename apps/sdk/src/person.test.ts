import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPersonStore } from './person.js';

const KEY = 'fnara:demo:anonymous';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('person', () => {
  it('keeps one anonymous id over page loads', () => {
    const first = createPersonStore('demo').current();
    expect(first).toEqual({ type: 'anonymous', id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/) });
    expect(createPersonStore('demo').current()).toEqual(first);
    expect(createPersonStore('other').current()).not.toEqual(first);
  });

  it('replaces a stored id that is not one', () => {
    localStorage.setItem(KEY, '<script>');
    const person = createPersonStore('demo');
    person.identify('u1');
    expect(person.mergeFrom()).toBeUndefined();

    localStorage.setItem(KEY, '<script>');
    expect(createPersonStore('demo').current().id).toMatch(/^[\w-]{36}$/);
  });

  it('works without storage', () => {
    vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Denied', 'SecurityError');
    });
    const person = createPersonStore('demo');
    expect(person.current()).toEqual(person.current());
    person.identify('u1');
    person.reset();
    expect(person.current().type).toBe('anonymous');
  });

  it('becomes known, and remembers who it was', () => {
    const person = createPersonStore('demo');
    const anonymous = person.current();
    expect(person.identify('u1', { plan: 'pro' }, { hash: 'abc' })).toBe(false);
    expect(person.current()).toEqual({ type: 'known', id: 'u1', hash: 'abc' });
    expect(person.mergeFrom()).toBe(anonymous.id);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('adds traits and keeps the hash for the same person', () => {
    const person = createPersonStore('demo');
    person.identify('u1', { plan: 'pro' }, { hash: 'abc' });
    person.identify('u1', { seats: 3 });
    expect(person.traits()).toEqual({ plan: 'pro', seats: 3 });
    expect(person.current()).toMatchObject({ hash: 'abc' });
  });

  it('starts over for a different person', () => {
    const person = createPersonStore('demo');
    person.current();
    person.identify('u1', { plan: 'pro' }, { hash: 'abc' });
    expect(person.identify('u2')).toBe(true);
    expect(person.traits()).toEqual({});
    expect(person.current()).toEqual({ type: 'known', id: 'u2' });
    expect(person.mergeFrom()).toBeUndefined();
  });

  it('keeps only trait values the contract allows', () => {
    const person = createPersonStore('demo');
    person.identify('u1', { a: 'x', b: 1, c: false, d: null, e: undefined, f: {}, g: NaN, h: () => 1 });
    expect(person.traits()).toEqual({ a: 'x', b: 1, c: false, d: null });
  });

  it('ignores an id that cannot be one', () => {
    const person = createPersonStore('demo');
    for (const id of ['', '  ', null, undefined, 'x'.repeat(201)]) person.identify(id as string);
    expect(person.current().type).toBe('anonymous');
    person.identify(42 as unknown as string);
    expect(person.current()).toEqual({ type: 'known', id: '42' });
  });

  it('is someone new after reset', () => {
    const person = createPersonStore('demo');
    const before = person.current();
    person.identify('u1', { plan: 'pro' });
    person.reset();
    expect(person.traits()).toEqual({});
    expect(person.current().type).toBe('anonymous');
    expect(person.current()).not.toEqual(before);
  });
});
