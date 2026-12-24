import type { Block } from '@fnara/contracts';
import { SaxesParser } from 'saxes';
import type { LiveUpdate } from './live-updates.js';
import { feedOf, languageOf, type PageContent, pageAnswer, updateAnswer } from './public-page.js';

const NOW = Date.parse('2026-12-20T10:00:00Z');
beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

const text: Block = { type: 'text', id: 'body', text: 'Hello' };
const update = (id: string, publishAt: string, more: Partial<LiveUpdate> = {}): LiveUpdate => ({ id, name: id, title: id, summary: '', labels: [], publishAt, blocks: [text], cover: null, translations: {}, ...more });
const page = (...updates: LiveUpdate[]): PageContent => ({
  projectId: 'project',
  title: "What's new",
  theme: { accentColor: '#000000', fontFamily: 'Inter', radius: 0 },
  languages: [{ code: 'en', direction: 'ltr' }, { code: 'ar', direction: 'rtl' }],
  updates,
});
const pictureUrl = (key: string) => `https://files.example/${key}`;
const list = (content: PageContent, code?: string) => pageAnswer(content, languageOf(content, code), pictureUrl);
const one = (content: PageContent, id: string, code?: string) => updateAnswer(content, id, languageOf(content, code), pictureUrl);
const feed = (content: PageContent) => feedOf(content, languageOf(content), pictureUrl, 'https://app.example.com/updates/acme');

it('shows an update dated tomorrow tomorrow, from what was already loaded', () => {
  const content = page(update('tomorrow', '2026-12-21T09:00:00.000Z'), update('old', '2026-12-01T09:00:00.000Z'));
  expect(list(content).updates.map(({ id }) => id)).toEqual(['old']);
  expect(one(content, 'tomorrow')).toBeUndefined();
  expect(feed(content)).not.toContain('tomorrow');
  vi.setSystemTime(Date.parse('2026-12-21T08:59:59Z'));
  expect(list(content).updates.map(({ id }) => id)).toEqual(['old']);
  vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z'));
  expect(list(content).updates.map(({ id }) => id)).toEqual(['tomorrow', 'old']);
});

it('leaves out the buttons that only work inside the app', () => {
  const button = (id: string, action: Extract<Block, { type: 'button' }>['action']): Block => ({ type: 'button', id, label: id, style: 'primary', action });
  const blocks = [text, button('tour', { type: 'start_flow', flowId: 'a' }), button('path', { type: 'open_page', url: '/a', newTab: false }), button('close', { type: 'close' }), button('site', { type: 'open_page', url: 'https://a.example', newTab: true })];
  expect(one(page(update('a', '2026-12-01T09:00:00.000Z', { blocks })), 'a')!.blocks.map(({ id }) => id)).toEqual(['body', 'site']);
});

it('answers in a language, line by line', () => {
  const content = page(update('a', '2026-12-01T09:00:00.000Z', { summary: 'Short', cover: { key: 'c.png', alt: 'Cover' }, translations: { ar: { 'updates.a.title': 'عنوان', 'updates.a.blocks.body.text': 'مرحبا' } } }));
  expect(one(content, 'a', 'AR')).toMatchObject({ title: 'عنوان', summary: 'Short', cover: { url: 'https://files.example/c.png' }, blocks: [{ text: 'مرحبا' }] });
  expect(one(content, 'a', 'fr')).toMatchObject({ title: 'a', blocks: [{ text: 'Hello' }] });
  expect(list(content, 'ar')).toMatchObject({ language: { code: 'ar', direction: 'rtl' }, updates: [{ title: 'عنوان' }] });
  expect(JSON.stringify(list(content))).not.toContain('Hello');
});

it('only works on the blocks that it answers with', () => {
  const untouchable = { get type(): never { throw new Error('This block was read'); } } as unknown as Block;
  const content = page(update('a', '2026-12-01T09:00:00.000Z'), ...Array.from({ length: 30 }, (_, n) => update(`b${n}`, '2026-11-01T09:00:00.000Z', { blocks: n < 29 ? [text] : [untouchable] })));
  expect(() => one(content, 'b29')).toThrow('This block was read');
  expect(one(content, 'a')).toMatchObject({ title: 'a' });
  expect(list(content).updates).toHaveLength(31);
  expect(feed(content).match(/<item>/g)).toHaveLength(30);
});

it('writes a feed that a reader can parse, whatever the texts hold', () => {
  const content = page(update('a', '2026-12-01T09:00:00.000Z', { title: `Tom & "Ann" <script>]]> \u0001\uFFFF🎉`, labels: [{ id: 'l', text: 'New & hot', color: '#000000' }] }));
  const texts: Record<string, string[]> = {};
  const parser = new SaxesParser();
  let open = '';
  parser.on('error', (error) => { throw error; });
  parser.on('opentag', ({ name }) => void (open = name));
  parser.on('text', (value) => void (value.trim() && (texts[open] ??= []).push(value)));
  parser.write(feed(content)).close();
  expect(texts).toMatchObject({
    title: ["What's new", 'Tom & "Ann" <script>]]> 🎉'],
    link: ['https://app.example.com/updates/acme', 'https://app.example.com/updates/acme/a'],
    pubDate: ['Tue, 01 Dec 2026 09:00:00 GMT'],
    category: ['New & hot'],
    description: ["What's new", 'Hello'],
  });
});
