import { whatStops } from './key-consequences';

describe('what stops when a key is replaced', () => {
  it('says when', () => {
    expect(whatStops('public', 0)).toMatch(/^Within a minute, sites that still have the old key/);
    expect(whatStops('public', 1)).toMatch(/^After 1 day, /);
    expect(whatStops('signing', 30)).toMatch(/^After 30 days, hashes made with the old secret are refused/);
  });
});
