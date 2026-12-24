import { fromLocal, toLocal, zoneText } from './local-time';

it('a time goes to the field and back', () => {
  const iso = '2026-07-01T10:30:00.000Z';
  expect(toLocal(iso)).toMatch(/^2026-0[67]-\d\dT\d\d:\d\d$/);
  expect(fromLocal(toLocal(iso))).toBe(iso);
  expect(toLocal(undefined)).toBe('');
  expect(fromLocal('')).toBeUndefined();
});

it('names the zone and its offset', () => expect(zoneText('2026-07-01T10:30:00Z')).toMatch(/^[\w/+-]+, GMT([+-]\d\d:\d\d)?$/));
