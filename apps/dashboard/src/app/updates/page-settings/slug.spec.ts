import { updatesPageSlugSchema } from '@fnara/contracts/schemas';
import { slugFrom } from './slug';

it('makes an address that the API takes from the name of a workspace', () => {
  expect(slugFrom('Tidemark Café')).toBe('tidemark-cafe');
  expect(slugFrom(' -- A & B 2 ')).toBe('a-b-2');
  for (const name of ['x'.repeat(63) + ' and more', 'Straße 12', '“Quoted”']) expect(updatesPageSlugSchema.safeParse(slugFrom(name)).success).toBe(true);
});

it('gives nothing when too little is left', () => {
  for (const name of ['', 'شركة', 'A!']) expect(slugFrom(name)).toBe('');
});
