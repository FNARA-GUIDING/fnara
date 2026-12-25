import { inParts } from './translations';

it('splits many lines so that the API takes each part, without losing one', () => {
  const lines = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`line${i}`, { text: 'ع'.repeat(4000), source: 'a'.repeat(4000) }]));
  const parts = inParts(lines);
  expect(parts.length).toBeGreaterThan(1);
  for (const part of parts) expect(new TextEncoder().encode(JSON.stringify({ lines: part })).length).toBeLessThan(100_000);
  expect(Object.assign({}, ...parts)).toEqual(lines);
  expect(inParts({})).toEqual([]);
});
