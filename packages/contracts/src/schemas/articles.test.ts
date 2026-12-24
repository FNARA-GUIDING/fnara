import { describe, expect, it } from 'vitest';
import { checkDraft, finishedArticleSchema, finishedUpdateSchema, updatesPageSlugSchema } from './index.js';

const article = (...blocks: unknown[]) => ({ title: 'A', summary: '', blocks });
const update = (more = {}) => ({ title: 'A', summary: '', blocks: [{ type: 'text', id: 'a', text: 'Hi' }], cover: null, labelIds: [], publishAt: null, ...more });
const id = '00000000-0000-0000-0000-000000000001';

describe('an article', () => {
  it('can be saved while it is unfinished, and not published', () => {
    const draft = { ...article({ type: 'html', id: 'a', html: '' }, { type: 'video', id: 'b', url: 'https://' }), title: '' };
    expect(checkDraft(finishedArticleSchema, draft)).toEqual([]);
    expect(finishedArticleSchema.safeParse(draft).success).toBe(false);
  });

  it.each([
    ['only empty tags', { type: 'html', id: 'a', html: '<p> <br /></p>' }],
    ['a video from elsewhere', { type: 'video', id: 'a', url: 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ' }],
    ['a button that closes', { type: 'button', id: 'a', label: 'A', style: 'primary', action: { type: 'close' } }],
  ])('cannot be published with %s', (_, block) => expect(finishedArticleSchema.safeParse(article(block)).success).toBe(false));

  it('can be only a picture', () => expect(finishedArticleSchema.safeParse(article({ type: 'html', id: 'a', html: '<p><img src="https://a.example/b" alt="" /></p>' })).success).toBe(true));

  it('is refused in another shape', () => {
    for (const draft of [article({ type: 'html', id: 'a', html: 1 }), article({ type: 'html', id: 'a', html: '', extra: 1 }), article({ type: 'html', html: '' }), { title: 'A' }]) {
      expect(checkDraft(finishedArticleSchema, draft)).not.toEqual([]);
    }
  });
});

describe('an update', () => {
  it.each([
    ['half a date', { publishAt: '2026-12' }],
    ['a year that cannot be stored', { publishAt: '0000-01-01T00:00:00Z' }],
    ['a picture without an id', { cover: { assetId: 'x', alt: '' } }],
    ['a label twice', { labelIds: [id, id] }],
    ['something that is no label', { labelIds: ['new'] }],
  ])('is not even saved with %s, because the database would refuse it', (_, more) => expect(checkDraft(finishedUpdateSchema, update(more))).not.toEqual([]));

  it('can be saved and published with all of it', () => {
    const draft = update({ cover: { assetId: id, alt: '' }, labelIds: [id], publishAt: '2026-12-24T09:00:00+02:00' });
    expect(finishedUpdateSchema.parse(draft)).toEqual(draft);
  });
});

it('an address is short, lowercase and safe in a link', () => {
  for (const slug of ['acme', 'acme-2', 'a1b']) expect(updatesPageSlugSchema.safeParse(slug).success).toBe(true);
  for (const slug of ['', 'ab', 'Acme', '-acme', 'acme-', 'a--b', 'a/b', 'a.b', 'é-é', 'a'.repeat(65)]) expect(updatesPageSlugSchema.safeParse(slug).success).toBe(false);
});
