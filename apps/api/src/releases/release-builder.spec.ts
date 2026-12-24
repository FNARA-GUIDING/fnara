import type { Block, Flow, FlowType, GuideDraft } from '@fnara/contracts';
import { STARTERS } from '../guides/starters.js';
import type { LiveArticle } from '../articles/article-files.js';
import type { LiveUpdate } from '../updates/live-updates.js';
import { buildRelease, type LiveContent, type LiveGuide } from './release-builder.js';

const guide = <T extends FlowType>(id: string, type: T, change: (body: GuideDraft<T>) => void = () => undefined, more: Partial<LiveGuide> = {}): LiveGuide => {
  const body = structuredClone(STARTERS[type]) as GuideDraft<T>;
  change(body);
  return { id, name: `Name of ${id}`, type, version: 1, body: body as unknown as GuideDraft, translations: {}, ...more };
};
const content = (guides: LiveGuide[], more: Partial<LiveContent> = {}): LiveContent => ({
  theme: { accentColor: '#6847f5', fontFamily: 'Inter, sans-serif', radius: 12 },
  maxPerDay: null,
  hoursBetween: null,
  languages: [{ code: 'en', direction: 'ltr', isMain: true }],
  guides,
  updates: [],
  articles: [],
  collections: [],
  ...more,
});
const start = (flowId: string, id = 'go'): Block => ({ type: 'button', id, label: 'Go', style: 'primary', action: { type: 'start_flow', flowId } });
const text: Block = { type: 'text', id: 'text', text: 'Hello' };
const flows = (...guides: LiveGuide[]) => buildRelease(content(guides), 1).flows;
const only = <T extends FlowType>(type: T, change: (body: GuideDraft<T>) => void) => flows(guide('one', type, change))[0] as Extract<Flow, { type: T }>;

it('holds the live guides, the theme, the limits and the languages', () => {
  const release = buildRelease(
    content([guide('tour', 'tour', undefined, { version: 3 })], {
      maxPerDay: 2,
      languages: [{ code: 'ar', direction: 'rtl', isMain: false }, { code: 'fr', direction: 'ltr', isMain: true }],
    }),
    7,
  );
  expect(release).toEqual({
    schemaVersion: 1,
    number: 7,
    theme: { accentColor: '#6847f5', fontFamily: 'Inter, sans-serif', radius: 12 },
    frequency: { maxPerDay: 2 },
    languages: { main: { code: 'fr', direction: 'ltr' }, translations: [{ code: 'ar', direction: 'rtl', texts: {} }] },
    flows: [{ id: 'tour', type: 'tour', version: 3, ...STARTERS.tour }],
    updates: [],
    articles: { collections: [], items: [], searchFiles: {} },
  });
  expect(JSON.stringify(release)).not.toContain('Name of');
});

it('refuses content that people cannot be shown, and unknown fields', () => {
  expect(() => flows(guide('one', 'tour', (body) => (body.content.steps = [])))).toThrow();
  expect(() => flows(guide('one', 'tour', (body) => Object.assign(body.content.steps[0]!, { note: 'internal' })))).toThrow();
  expect(() => flows({ ...guide('one', 'tour'), body: {} as GuideDraft })).toThrow();
});

describe('a link to a guide that is not live', () => {
  it('stays when the guide is live', () => {
    const [tour] = flows(guide('one', 'tour', (body) => body.content.steps[0]!.blocks.push(start('two'))), guide('two', 'survey'));
    expect(JSON.stringify(tour)).toContain('"flowId":"two"');
  });

  it('loses its button', () => {
    expect(only('tour', (body) => body.content.steps[0]!.blocks.push(start('gone'))).content).toEqual(STARTERS.tour.content);
    expect(only('announcement', (body) => (body.content.blocks = [text, start('gone')])).content.blocks).toEqual([text]);
  });

  const closing = { ...start('gone'), action: { type: 'close' } };
  it('keeps a button that closes where people would be stuck without it', () => {
    expect(only('tour', (body) => (body.content.steps[0]!.blocks = [text, start('gone')])).content.steps[0]!.blocks).toEqual([text, closing]);
    expect(only('announcement', (body) => Object.assign(body.content, { dismissible: false, blocks: [text, start('gone')] })).content.blocks).toEqual([text, closing]);
    const hotspot = only('hotspot', (body) => Object.assign(body.content.hotspots[0]!, { element: { selectors: [{ kind: 'css', value: 'a' }], grade: 'stable' }, blocks: [start('gone')] }));
    expect(hotspot.content.hotspots[0]!.blocks).toEqual([closing]);
  });

  it('takes its checklist item along', () => {
    const checklist = only('checklist', (body) => {
      const [first] = body.content.items;
      body.content.items.push({ ...first!, id: 'wait', doneWhen: { type: 'flow_completed', flowId: 'gone' } }, { ...first!, id: 'open', action: { type: 'start_flow', flowId: 'gone' } });
    });
    expect(checklist.content.items.map(({ id }) => id)).toEqual(['first']);
  });

  it('takes along a checklist that is left empty, and then the links to that one', () => {
    const checklist = guide('list', 'checklist', (body) => (body.content.items[0]!.doneWhen = { type: 'flow_completed', flowId: 'gone' }));
    const center = guide('center', 'resource_center', (body) => {
      body.content.sections = [
        { type: 'checklist', id: 'tasks', title: 'Tasks', flowId: 'list' },
        { type: 'flows', id: 'guides', title: 'Guides', items: [{ id: 'a', title: 'A', flowId: 'gone' }] },
        { type: 'flows', id: 'more', title: 'More', items: [{ id: 'b', title: 'B', flowId: 'gone' }, { id: 'c', title: 'C', flowId: 'tour' }] },
      ];
    });
    const [tour, help, ...rest] = flows(guide('tour', 'tour'), checklist, center);
    expect(rest).toEqual([]);
    expect(tour!.id).toBe('tour');
    expect(help!.content).toMatchObject({ sections: [{ id: 'more', items: [{ id: 'c' }] }] });
  });
});

it('keeps only translations of texts that are in the file', () => {
  const at = 'flows.one.content.steps.welcome.blocks';
  const texts = { [`${at}.title.text`]: 'Bienvenue', [`${at}.go.label`]: 'Partir', [`${at}.old.text`]: 'Ancien' };
  const tour = guide('one', 'tour', (body) => body.content.steps[0]!.blocks.push(start('gone')), { translations: { fr: texts, de: { [`${at}.title.text`]: 'Hallo' } } });
  const languages: LiveContent['languages'] = [{ code: 'en', direction: 'ltr', isMain: true }, { code: 'fr', direction: 'ltr', isMain: false }];
  expect(buildRelease(content([tour], { languages }), 1).languages.translations).toEqual([{ code: 'fr', direction: 'ltr', texts: { [`${at}.title.text`]: 'Bienvenue' } }]);
});

describe('updates and articles', () => {
  const update = (blocks: Block[], translations = {}): LiveUpdate => ({
    id: 'news', name: 'Internal', title: 'News', summary: ' ', labels: [], publishAt: '2099-01-01T00:00:00.000Z', cover: { key: 'p/a/picture.png', alt: 'Cover' }, blocks, translations,
  });
  const languages: LiveContent['languages'] = [{ code: 'en', direction: 'ltr', isMain: true }, { code: 'fr', direction: 'ltr', isMain: false }];
  const addresses = { picture: (key: string) => `https://files.example/${key}`, article: (path: string) => `https://files.example/${path}` };

  it('are in the file with their addresses and translations, also when the date is in the future', () => {
    const article: LiveArticle = { id: 'help', name: 'Internal', versionId: 'v', version: 2, title: 'Help', summary: '', collectionId: null, translations: { fr: { 'articles.items.help.title': 'Aide' } } };
    const release = buildRelease(content([], { languages, updates: [update([text], { fr: { 'updates.news.title': 'Nouvelles' } })], articles: [article] }), 1, addresses);
    expect(release.updates).toEqual([{ id: 'news', title: 'News', labels: [], publishAt: '2099-01-01T00:00:00.000Z', cover: { url: 'https://files.example/p/a/picture.png', alt: 'Cover' }, blocks: [text] }]);
    expect(release.articles.items[0]!.files['fr']).toMatch(/^https:\/\/files\.example\/articles\//);
    expect(release.languages.translations[0]!.texts).toEqual({ 'updates.news.title': 'Nouvelles', 'articles.items.help.title': 'Aide' });
    expect(JSON.stringify(release)).not.toContain('Internal');
  });

  it('lose a button to a guide that is not live', () => {
    const { updates } = buildRelease(content([guide('tour', 'tour')], { updates: [update([text, start('gone'), start('tour', 'stays')])] }), 1);
    expect(updates[0]!.blocks.map(({ id }) => id)).toEqual(['text', 'stays']);
  });
});
