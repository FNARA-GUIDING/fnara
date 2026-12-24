import { describe, expect, it } from 'vitest';
import { peopleQuerySchema, personCheckQuerySchema } from './people.js';

describe('people', () => {
  it('takes a search with rules, and refuses what it does not know', () => {
    expect(peopleQuerySchema.safeParse({}).success).toBe(true);
    expect(peopleQuerySchema.safeParse({ search: 'ann', tab: 'new', page: 2, rules: { match: 'any', rules: [{ trait: 'plan', op: 'is_set' }] } }).success).toBe(true);
    for (const wrong of [{ tab: 'old' }, { page: 0 }, { page: 1.5 }, { search: 'a'.repeat(201) }, { sort: 'name' }]) {
      expect(peopleQuerySchema.safeParse(wrong).success).toBe(false);
    }
  });

  it('checks only an address of a page', () => {
    expect(personCheckQuerySchema.safeParse({}).success).toBe(true);
    expect(personCheckQuerySchema.safeParse({ url: 'https://app.example.com/home?tab=1' }).success).toBe(true);
    expect(personCheckQuerySchema.safeParse({ url: '/home' }).success).toBe(false);
  });
});
