import type { ArticleDraft } from '@fnara/contracts';
import { articleFileSchema } from '@fnara/contracts/schemas';
import { articleFile, articleIndex, type LiveArticle, searchEntry } from './article-files.js';

const languages = [{ code: 'en', direction: 'ltr' as const, isMain: true }, { code: 'fr', direction: 'ltr' as const, isMain: false }, { code: 'ar', direction: 'rtl' as const, isMain: false }];
const article = (id: string, more: Partial<LiveArticle> = {}): LiveArticle => ({ id, name: id, versionId: `version-${id}`, version: 1, title: id, summary: '', collectionId: null, translations: {}, ...more });
const index = (articles: LiveArticle[], more = {}) => articleIndex({ languages, articles, collections: [], ...more }, 'en', (path) => path);
const body: ArticleDraft = {
  title: 'Invite people',
  summary: 'Two ways.',
  blocks: [
    { type: 'html', id: 'text', html: '<p>Open <strong>Team</strong>.</p>' },
    { type: 'image', id: 'picture', url: 'https://example.com/a.png', alt: 'The team page' },
    { type: 'button', id: 'go', label: 'Open Team', style: 'primary', action: { type: 'open_page', url: '/team', newTab: false } },
  ],
};

describe('the index', () => {
  it('has a file in each language with a translation, and always in the main one', () => {
    const { items, searchFiles } = index([article('a', { translations: { fr: {}, de: {} } }), article('b', { version: 3, summary: 'About b' })]);
    expect(items).toEqual([
      { id: 'a', title: 'a', files: { en: 'articles/1/a/1.json', fr: 'articles/1/a/1.fr.json' } },
      { id: 'b', title: 'b', summary: 'About b', files: { en: 'articles/1/b/3.json' } },
    ]);
    expect(Object.keys(searchFiles)).toEqual(['en', 'fr']);
    expect(index([])).toEqual({ collections: [], items: [], searchFiles: {} });
  });

  it('gives the search file another name when a version changes, and only then', () => {
    const [a, b] = [article('a'), article('b')];
    const { en } = index([a, b]).searchFiles;
    expect(index([b, { ...a, collectionId: 'c' }]).searchFiles['en']).toBe(en);
    expect(index([a, { ...b, versionId: 'newer' }]).searchFiles['en']).not.toBe(en);
    expect(index([a]).searchFiles['en']).not.toBe(en);
  });

  it('gives a file another name when its language becomes the main one', () => {
    const [before, after] = ['en', 'fr'].map((main) =>
      articleIndex({ languages: languages.map((one) => ({ ...one, isMain: one.code === main })), collections: [], articles: [article('a', { translations: { fr: {} } })] }, main, (path) => path),
    );
    // The main texts are the ones that were written, in whatever language the project says that is.
    expect(before!.items[0]!.files['fr']).not.toBe(after!.items[0]!.files['fr']);
  });

  it('leaves out collections without articles', () => {
    const collections = [['top', null], ['inside', 'top'], ['empty', null], ['empty-inside', 'top']].map(([id, parentId]) => ({ id: id!, title: id!, parentId: parentId! }));
    expect(index([article('a', { collectionId: 'inside' })], { collections }).collections).toEqual([{ id: 'top', title: 'top' }, { id: 'inside', title: 'inside', parentId: 'top' }]);
  });
});

describe('a file', () => {
  it('has the translated lines, and the main language for the rest', () => {
    const texts = { 'articles.items.a.title': 'Inviter', 'articles.items.a.blocks.text.html': '<p>Ouvrez.</p>', 'articles.items.a.blocks.go.action.url': 'https://evil.example', 'articles.items.b.summary': 'Autre' };
    const file = articleFile('a', body, texts);
    expect(file).toMatchObject({ title: 'Inviter', summary: 'Two ways.', blocks: [{ html: '<p>Ouvrez.</p>' }, { alt: 'The team page' }, { label: 'Open Team', action: { url: '/team' } }] });
    expect(articleFileSchema.parse(file)).toEqual(file);
  });

  it('is clean, also when a translation or an old version is not', () => {
    const script = '<p>a</p><script>alert(1)</script>';
    const old: ArticleDraft = { ...body, blocks: [{ type: 'html', id: 'text', html: script }] };
    expect(JSON.stringify([articleFile('a', old), articleFile('a', body, { 'articles.items.a.blocks.text.html': script })])).not.toMatch(/script|alert/);
  });
});

it('the search entry has every word once', () => {
  expect(searchEntry(articleFile('a', body))).toEqual({ id: 'a', title: 'Invite people', summary: 'Two ways.', words: 'open team the page' });
  expect(searchEntry(articleFile('a', { ...body, blocks: [{ type: 'text', id: 't', text: 'Élan, ÉLAN! مرحبًا 2026' }] })).words).toBe('élan مرحبًا 2026');
});
