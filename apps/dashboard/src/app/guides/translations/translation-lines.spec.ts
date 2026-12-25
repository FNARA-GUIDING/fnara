import { linesOf, linesOfUpdate, stateOf } from './translation-lines';

const draft = (content: object) => ({ content });
const lines = (...args: Parameters<typeof linesOf>) => linesOf(...args).map(({ name, lines }) => [name, ...lines.map(({ key, label, text }) => `${key.replace('flows.g.content.', '')} | ${label} | ${text}`)]);

describe('the lines to translate', () => {
  it('are grouped by step, without empty texts and what is not a text', () => {
    const blocks = [
      { type: 'heading', id: 'h', text: 'Hello' },
      { type: 'image', id: 'i', url: 'https://example.com/a.png', alt: '' },
      { type: 'button', id: 'b', label: 'Next', style: 'primary', action: { type: 'next' } },
    ];
    const steps = [{ id: 'one', blocks, size: 'small' }, { id: 'two', blocks: [] }, { id: 'three', blocks: [{ type: 'image', id: 'i', url: '', alt: 'A boat' }] }];
    expect(lines('tour', 'g', draft({ steps, showBack: true }))).toEqual([
      ['Step 1', 'steps.one.blocks.h.text | Title | Hello', 'steps.one.blocks.b.label | Button | Next'],
      ['Step 3', 'steps.three.blocks.i.alt | Picture description | A boat'],
    ]);
  });

  it('come in the order people read them, whatever order the database gives', () => {
    const questions = [{ options: [{ id: 'a', label: 'Yes' }], id: 'q', text: 'One answer', title: 'Happy?', type: 'single_choice' }];
    expect(lines('survey', 'g', draft({ questions, thankYou: 'Thanks' }))).toEqual([
      ['Question 1', 'questions.q.title | Question | Happy?', 'questions.q.text | Text | One answer', 'questions.q.options.a.label | Choice | Yes'],
      ['Whole guide', 'thankYou | Thank-you message | Thanks'],
    ]);
  });

  it('are found inside a resource center, and in a guide without a list', () => {
    const sections = [{ id: 's', type: 'links', title: 'Links', items: [{ id: 'l', title: 'Status', text: 'Is it up?', url: 'https://example.com' }] }];
    expect(lines('resource_center', 'g', draft({ title: 'Help', sections, button: { label: 'Help?', corner: 'bottom-left' } }))).toEqual([
      ['Section 1', 'sections.s.title | Title | Links', 'sections.s.items.l.title | Entry | Status', 'sections.s.items.l.text | Text of the entry | Is it up?'],
      ['Whole guide', 'title | Title | Help', 'button.label | Button | Help?'],
    ]);
    expect(lines('announcement', 'g', draft({ blocks: [{ type: 'text', id: 't', text: 'New' }] }))).toEqual([['Content', 'blocks.t.text | Text | New']]);
    expect(linesOf('tour', 'g', draft({}))).toEqual([]);
  });

  it('are found in a product update, with the description of its cover', () => {
    const blocks = [{ type: 'heading', id: 'h', text: 'Hello' }];
    const update = { title: 'News', summary: 'In short', blocks, cover: { assetId: 'a', alt: 'A boat' }, labelIds: ['l'], publishAt: null };
    expect(linesOfUpdate('u', update).map(({ name, lines }) => [name, ...lines.map(({ key, label, text }) => `${key} | ${label} | ${text}`)])).toEqual([
      ['Title and summary', 'updates.u.title | Title | News', 'updates.u.summary | Summary | In short'],
      ['Content', 'updates.u.blocks.h.text | Title | Hello'],
      ['Cover picture', 'updates.u.cover.alt | Description | A boat'],
    ]);
    expect(linesOfUpdate('u', { title: 'News', summary: '', blocks: [], cover: null }).map(({ name }) => name)).toEqual(['Title and summary']);
  });

  it('are outdated when the text changed after it was translated', () => {
    const line = { key: 'k', label: 'Text', text: 'Hello' };
    expect([undefined, { text: ' ', source: 'Hello' }, { text: 'Salut', source: 'Hi' }, { text: 'Salut', source: 'Hello' }].map((translated) => stateOf(line, translated))).toEqual(['missing', 'missing', 'outdated', 'done']);
  });
});
