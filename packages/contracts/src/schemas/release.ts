import { z } from 'zod';
import type { ChecklistFlow, Flow } from '../flows.js';
import type { Release } from '../release.js';
import { blockSchema, blocksSchema, hasButton, leavesPage } from './blocks.js';
import { dateTimeSchema, hexColorSchema, httpUrlSchema, idSchema, languageCodeSchema, listOf, recordOf, text } from './common.js';
import { flowSchema } from './flows.js';

const releaseNumberSchema = z.number().int().positive();

export const releasePointerSchema = z.strictObject({ release: releaseNumberSchema, url: httpUrlSchema });

// A list of names. An unquoted word cannot start with a digit in CSS.
const FONT_WORD = '[\\p{L}_-][\\p{L}\\p{N}_-]*';
const FONT_QUOTED = '[\\p{L}\\p{N}][\\p{L}\\p{N} _-]*';
const FONT = `(?:${FONT_WORD}(?: +${FONT_WORD})*|"${FONT_QUOTED}"|'${FONT_QUOTED}')`;
const FONT_FAMILY = new RegExp(`^${FONT}(?: *, *${FONT})*$`, 'u');

export const themeSchema = z.strictObject({
  accentColor: hexColorSchema,
  // The value goes into a style sheet, so nothing that could end the declaration.
  fontFamily: z.string().max(200).regex(FONT_FAMILY, 'Use font names separated by commas, with quotes around a name like "Exo 2"'),
  radius: z.number().int().min(0).max(24),
});

const language = { code: languageCodeSchema, direction: z.enum(['ltr', 'rtl']) };

export const languageSchema = z.strictObject(language);
export const translationSchema = z.strictObject({ ...language, texts: recordOf(z.string(), text(4000)) });

export const languagesSchema = z
  .strictObject({ main: languageSchema, translations: z.array(translationSchema).max(50) })
  .refine((l) => new Set([l.main, ...l.translations].map((x) => x.code.toLowerCase())).size === l.translations.length + 1, {
    path: ['translations'],
    message: 'Each language can be there once',
  });

export const frequencyLimitsSchema = z.strictObject({
  maxPerDay: z.number().int().positive().optional(),
  hoursBetween: z.number().int().positive().optional(),
});

export const productUpdateSchema = z.strictObject({
  id: idSchema,
  title: text(200),
  summary: text(500).optional(),
  cover: z.strictObject({ url: httpUrlSchema, alt: z.string().max(200) }).optional(),
  labels: listOf(z.strictObject({ id: idSchema, text: text(40), color: hexColorSchema }), 0, 10),
  publishAt: dateTimeSchema,
  blocks: blocksSchema,
});

const filesSchema = recordOf(languageCodeSchema, httpUrlSchema);

export const articleCollectionSchema = z.strictObject({ id: idSchema, title: text(120), parentId: idSchema.optional() });

export const articleEntrySchema = z.strictObject({
  id: idSchema,
  title: text(200),
  summary: text(500).optional(),
  collectionId: idSchema.optional(),
  files: filesSchema,
});

/** About twice an article of 5,000 words. */
export const MAX_HTML = 100_000;
const isEmptyHtml = (html: string) => !html.includes('<img') && !/\S/.test(html.replace(/<[^<>]*>/g, ''));

/** Checks the size, not the markup: the API cleans that. */
export const richTextBlockSchema = z.strictObject({
  type: z.literal('html'),
  id: idSchema,
  html: z.string().max(MAX_HTML).refine((html) => !isEmptyHtml(html), 'Must not be empty'),
});
export const articleBlockSchema = z.discriminatedUnion('type', [...blockSchema.options, richTextBlockSchema]);
export const articleBlocksSchema = listOf(articleBlockSchema, 1, 400).refine(
  (blocks) => blocks.every((block) => block.type !== 'button' || block.action.type === 'open_page' || block.action.type === 'start_flow'),
  'A button in an article opens a page or starts a guide',
);

export const articleFileSchema = z.strictObject({ id: idSchema, title: text(200), summary: text(500).optional(), blocks: articleBlocksSchema });
export const articleSearchEntrySchema = z.strictObject({ id: idSchema, title: text(200), summary: text(500).optional(), words: z.string() });
export const articleSearchFileSchema = z.strictObject({ items: listOf(articleSearchEntrySchema, 0, 5000) });

export const articleIndexSchema = z.strictObject({
  collections: listOf(articleCollectionSchema, 0, 500),
  items: listOf(articleEntrySchema, 0, 5000),
  searchFiles: filesSchema,
});

/** Strict on purpose: an unknown field, such as a draft or a note, must not reach a public file. */
export const releaseSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    number: releaseNumberSchema,
    theme: themeSchema,
    languages: languagesSchema,
    frequency: frequencyLimitsSchema,
    flows: listOf(flowSchema, 0, 1000),
    updates: listOf(productUpdateSchema, 0, 1000),
    articles: articleIndexSchema,
  })
  .superRefine((release, ctx) => {
    const report = (path: PropertyKey[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    checkFlowReferences(release, report);
    checkFlowCompletion(release, report);
    checkArticles(release, report);
    release.languages.translations.forEach((t, i) => {
      for (const key of Object.keys(t.texts)) {
        if (!isTranslatable(release, key)) report(['languages', 'translations', i, 'texts', key], 'No such text in this release');
      }
    });
  });

type Report = (path: PropertyKey[], message: string) => void;

function checkFlowReferences(release: Release, report: Report): void {
  const types = new Map(release.flows.map((f) => [f.id, f.type]));

  const walk = (value: unknown, path: PropertyKey[]): void => {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, child] of Object.entries(value)) {
      const at = [...path, Array.isArray(value) ? Number(key) : key];
      if (key === 'flowId' && !types.has(child)) report(at, `Flow "${child}" is not in this release`);
      else walk(child, at);
    }
  };
  walk(release.flows, ['flows']);
  walk(release.updates, ['updates']);

  const centers = release.flows.filter((f) => f.type === 'resource_center');
  if (centers.length > 1) report(['flows'], 'Only one resource center can be live');

  release.flows.forEach((flow, i) => {
    if (flow.type !== 'resource_center') return;
    flow.content.sections.forEach((s, j) => {
      if (s.type !== 'checklist') return;
      const type = types.get(s.flowId);
      if (type && type !== 'checklist') report(['flows', i, 'content', 'sections', j, 'flowId'], 'This flow is not a checklist');
    });
  });
}

/** Whether a flow can complete, by the rules on `Flow`. What a checklist waits for is checked on its own items. */
function canComplete(flow: Flow): boolean {
  switch (flow.type) {
    case 'announcement':
      return hasButton(flow.content.blocks, 'done');
    case 'resource_center':
      return false;
    case 'tour':
      for (const { blocks, advance, skipWhen } of flow.content.steps) {
        if (hasButton(blocks, 'done')) return true;
        const movesOn = advance.type !== 'button' || hasButton(blocks, 'next') || leavesPage(blocks) || skipWhen;
        // A missing element may also move the tour on, but that is not something to wait for.
        // A step without any of these buttons is refused on its own.
        if (!movesOn && hasButton(blocks, 'close', 'start_flow')) return false;
      }
      return true;
    case 'checklist':
    case 'hotspot':
    case 'survey':
      return true;
  }
}

/** An item that waits for a flow must be able to get done. */
function checkFlowCompletion({ flows }: Release, report: Report): void {
  const places = new Map(flows.map((flow, i) => [flow.id, { flow, i }]));
  const open = new Set<string>();
  const checked = new Set<string>();

  // Follows the links from checklist to checklist. A link back to one that is still open closes a circle.
  const check = (checklist: ChecklistFlow, i: number): void => {
    open.add(checklist.id);
    checklist.content.items.forEach(({ doneWhen }, j) => {
      const target = doneWhen.type === 'flow_completed' ? places.get(doneWhen.flowId) : undefined;
      if (!target) return;
      const at = ['flows', i, 'content', 'items', j, 'doneWhen', 'flowId'];
      if (!canComplete(target.flow)) report(at, 'This flow can never be completed, so the item would never be done');
      else if (open.has(target.flow.id)) report(at, 'Checklists that wait for each other, or for themselves, can never be completed');
      else if (target.flow.type === 'checklist' && !checked.has(target.flow.id)) check(target.flow, target.i);
    });
    open.delete(checklist.id);
    checked.add(checklist.id);
  };
  for (const { flow, i } of places.values()) if (flow.type === 'checklist' && !checked.has(flow.id)) check(flow, i);
}

function checkArticles({ articles, languages }: Release, report: Report): void {
  const collections = new Map(articles.collections.map((c) => [c.id, c]));
  articles.collections.forEach((c, i) => {
    if (c.parentId === undefined) return;
    const parent = collections.get(c.parentId);
    if (!parent || parent.parentId !== undefined || parent === c) {
      report(['articles', 'collections', i, 'parentId'], 'The parent must be another top-level collection');
    }
  });

  const codes = new Set([languages.main, ...languages.translations].map((l) => l.code));
  const checkFiles = (files: Record<string, string>, path: PropertyKey[]) => {
    if (!Object.hasOwn(files, languages.main.code)) report(path, 'The main language is missing');
    for (const code of Object.keys(files)) if (!codes.has(code)) report([...path, code], 'Not a language of this release');
  };
  articles.items.forEach((a, i) => {
    if (a.collectionId !== undefined && !collections.has(a.collectionId)) {
      report(['articles', 'items', i, 'collectionId'], 'No such collection');
    }
    checkFiles(a.files, ['articles', 'items', i, 'files']);
  });
  if (articles.items.length > 0) checkFiles(articles.searchFiles, ['articles', 'searchFiles']);
}

// Addresses are left out: a translation is not checked as an address, so it must not replace one.
/** The fields that can be translated, in the order people read them. The last part of a translation key is one of them. */
export const TEXT_FIELDS: ReadonlySet<string> = new Set([
  'title', 'subtitle', 'summary', 'text', 'html', 'alt', 'label', 'lowLabel',
  'highLabel', 'buttonLabel', 'finishedMessage', 'thankYou',
]);

/** Follows a translation key (see `Translation`) and tells whether it ends at a text people see. */
export function isTranslatable(release: Release, key: string): boolean {
  return TEXT_FIELDS.has(key.split('.').at(-1) ?? '') && textAt(release, key) !== undefined;
}

/** The text that a translation key leads to, from the top of a release or of something with the same shape. */
export function textAt(root: object, key: string): string | undefined {
  let value: unknown = root;
  for (const part of key.split('.')) {
    if (Array.isArray(value)) value = value.find((entry) => entry?.id === part);
    else if (typeof value === 'object' && value !== null && Object.hasOwn(value, part)) value = (value as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof value === 'string' ? value : undefined;
}

/** Every text that can be translated, with its key. `at` is where the value is: the start of its keys. Texts that are empty are left out. */
export function textsOf(value: unknown, at: string): [key: string, text: string][] {
  if (Array.isArray(value)) return value.flatMap((entry: { id?: string } | null) => (entry?.id ? textsOf(entry, `${at}.${entry.id}`) : []));
  if (typeof value !== 'object' || value === null) return [];
  const fields = value as Record<string, unknown>;
  const own = [...TEXT_FIELDS].flatMap((field): [string, string][] => {
    const text = Object.hasOwn(fields, field) ? fields[field] : undefined;
    return typeof text === 'string' && /\S/.test(text) ? [[`${at}.${field}`, text]] : [];
  });
  return [...own, ...Object.entries(fields).flatMap(([field, inside]) => (typeof inside === 'object' ? textsOf(inside, `${at}.${field}`) : []))];
}
