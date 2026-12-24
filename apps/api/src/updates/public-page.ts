import type { Block, Language, ProductUpdate, PublicUpdatesPage, Theme } from '@fnara/contracts';
import { localized } from '../content/localized.js';
import { type LiveUpdate, toProductUpdate } from './live-updates.js';

/** All that a public page needs, in every language, also with updates from the future. */
export interface PageContent {
  projectId: string;
  title: string;
  theme: Theme;
  /** The main one first. */
  languages: Language[];
  updates: LiveUpdate[];
}

/** An unknown language gives the main one. */
export const languageOf = ({ languages }: PageContent, code?: string): Language =>
  languages.find((language) => language.code.toLowerCase() === code?.toLowerCase()) ?? languages[0] ?? { code: 'en', direction: 'ltr' };

type PictureUrl = (key: string) => string;

/** What people may see now. The date is looked at here, so an update appears by itself. */
const visible = ({ updates }: PageContent) => updates.filter(({ publishAt }) => Date.parse(publishAt) <= Date.now());

/** Copies every block, and a page can have a thousand updates: only for what goes into the answer. */
function inLanguage(update: LiveUpdate, { code }: Language, pictureUrl: PictureUrl): ProductUpdate {
  const blocks = update.blocks.filter(worksOutsideTheApp);
  return localized(toProductUpdate({ ...update, blocks }, pictureUrl), `updates.${update.id}`, update.translations[code] ?? {});
}

/** A guide and a path like /billing exist only on the customer's own site. */
const worksOutsideTheApp = (block: Block) => block.type !== 'button' || (block.action.type === 'open_page' && !block.action.url.startsWith('/'));

export function pageAnswer(page: PageContent, language: Language, pictureUrl: PictureUrl): PublicUpdatesPage {
  const { title, theme, languages } = page;
  const updates = visible(page)
    .map((update) => inLanguage({ ...update, blocks: [] }, language, pictureUrl))
    .map(({ id, title, summary, cover, labels, publishAt }) => ({ id, title, summary, cover, labels, publishAt }));
  return { title, theme, language, languages, updates };
}

export function updateAnswer(page: PageContent, id: string, language: Language, pictureUrl: PictureUrl): ProductUpdate | undefined {
  const update = visible(page).find((one) => one.id === id);
  return update && inLanguage(update, language, pictureUrl);
}

const MAX_FEED = 30;
// XML has no way to write these.
const NOT_IN_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const xml = (text: string) => text.replace(NOT_IN_XML, '').replace(/[&<>"']/g, (character) => ESCAPES[character]!);

/** RSS 2.0. `pageUrl` is where people read the page. */
export function feedOf(page: PageContent, language: Language, pictureUrl: PictureUrl, pageUrl: string): string {
  const title = xml(page.title);
  const newest = visible(page).slice(0, MAX_FEED);
  const items = newest.map((one) => inLanguage(one, language, pictureUrl)).map((update) => {
    const link = xml(`${pageUrl}/${update.id}`);
    return `<item>
<title>${xml(update.title)}</title>
<link>${link}</link>
<guid isPermaLink="false">${xml(update.id)}</guid>
<pubDate>${new Date(update.publishAt).toUTCString()}</pubDate>
${update.labels.map(({ text }) => `<category>${xml(text)}</category>\n`).join('')}<description>${xml(update.summary ?? firstText(update.blocks))}</description>
</item>
`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
<title>${title}</title>
<link>${xml(pageUrl)}</link>
<description>${title}</description>
<language>${xml(language.code)}</language>
${items.join('')}</channel>
</rss>
`;
}

const firstText = (blocks: Block[]) => blocks.find((block) => block.type === 'text')?.text ?? '';
