import { describe, expect, it } from 'vitest';
import { changeReleaseSettingsSchema, publishSchema } from './index.js';

const id = 'aaaaaaaa-0000-4000-8000-000000000001';

it('publishes each item once, however its id is written', () => {
  expect(publishSchema.parse({ itemIds: [id.toUpperCase()] })).toEqual({ itemIds: [id] });
  expect(publishSchema.safeParse({ itemIds: [id, id.toUpperCase()] }).success).toBe(false);
  expect(publishSchema.safeParse({ itemIds: [] }).success).toBe(false);
});

describe('release settings', () => {
  const accepts = (change: unknown) => changeReleaseSettingsSchema.safeParse(change).success;
  const en = { code: 'en', direction: 'ltr' };

  it('take a part, or no limits', () => {
    expect(accepts({ frequency: {} })).toBe(true);
    expect(accepts({ frequency: { maxPerDay: 0 } })).toBe(false);
    expect(accepts({ frequency: { hoursBetween: 3_000_000_000 } })).toBe(false);
  });

  it('hold each language once', () => {
    expect(accepts({ languages: { main: en, others: [{ code: 'ar', direction: 'rtl' }] } })).toBe(true);
    expect(accepts({ languages: { main: en, others: [{ code: 'EN', direction: 'ltr' }] } })).toBe(false);
  });
});
