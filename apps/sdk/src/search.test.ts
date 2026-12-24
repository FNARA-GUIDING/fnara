import { describe, expect, it } from 'vitest';
import { createSearch } from './search.js';

const search = createSearch([
  { item: 'project', title: 'Create your first project', words: 'before you start press the button choose a name' },
  { item: 'invite', title: 'Invite people', summary: 'Work together', words: 'open the settings send an email to a teammate project' },
  { item: 'billing', title: 'Billing and invoices', words: 'pay by card or bank transfer' },
  { item: 'cafe', title: 'Réserver un café', words: 'à emporter' },
  { item: 'arabic', title: 'أنشئ مشروعك', words: 'قبل أن تبدأ' },
  { item: 'chinese', title: '创建您的第一个项目' },
]);

describe('search', () => {
  it.each([
    ['a word', 'billing', ['billing']],
    ['the title before the text', 'project', ['project', 'invite']],
    ['the start of a word', 'invo', ['billing']],
    ['the middle of a word', 'mate', ['invite']],
    ['capitals and accents', 'CAFE reserver', ['cafe']],
    ['words in any order', 'people invite', ['invite']],
    ['a wrong letter', 'billong', ['billing']],
    ['a missing letter', 'projct', ['project', 'invite']],
    ['one letter too many', 'emaiil', ['invite']],
    ['two letters the wrong way round', 'tranfser', ['billing']],
    ['a mistake in a word that is not finished', 'invoc', ['billing']],
    ['a question with words that are nowhere', 'how create project', ['project']],
    ['Arabic without its marks', 'انشئ', ['arabic']],
    ['a language without spaces', '项目', ['chinese']],
  ])('finds %s', (_, text, found) => expect(search(text)).toEqual(found));

  it.each([['nothing like it', 'zebra'], ['a short word with a mistake', 'pai'], ['mostly other words', 'zebra giraffe elephant card'], ['no words', ' ?! ']])('does not find %s', (_, text) =>
    expect(search(text)).toEqual([]),
  );

  it('is quick with a thousand long articles', () => {
    const word = (i: number) => (i * 7919).toString(36).padStart(6, 'x');
    const big = createSearch(Array.from({ length: 1000 }, (_, i) => ({ item: i, title: `Article ${i}`, words: Array.from({ length: 300 }, (_, j) => word(i * 300 + j)).join(' ') })));
    const before = performance.now();
    big('someting wrnog');
    // Far more than it takes, for a busy test machine.
    expect(performance.now() - before).toBeLessThan(2000);
  });
});
