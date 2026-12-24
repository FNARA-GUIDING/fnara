import type { Block, Flow, FlowType, GuideDraft, Language, Release, Theme } from '@fnara/contracts';
import { flowSchema, hasButton, hasWayOn, isTranslatable, productUpdateSchema, releaseSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { articleIndex, type LiveArticle, type LiveCollection } from '../articles/article-files.js';
import { type LiveUpdate, toProductUpdate } from '../updates/live-updates.js';

/** The live version of a guide that people can see. */
export interface LiveGuide {
  id: string;
  /** For our own messages. Never part of the file. */
  name: string;
  type: FlowType;
  version: number;
  body: GuideDraft;
  /** Language code to texts. The keys are those of `Translation` in the contracts. */
  translations: Record<string, Record<string, string>>;
}

export interface LiveContent {
  theme: Theme;
  maxPerDay: number | null;
  hoursBetween: number | null;
  languages: (Language & { isMain: boolean })[];
  guides: LiveGuide[];
  updates: LiveUpdate[];
  articles: LiveArticle[];
  collections: LiveCollection[];
}

/** Where files are, from their path. */
export interface Addresses {
  picture: (key: string) => string;
  article: (path: string) => string;
}
/** For a check, before anything is written. */
const NOWHERE: Addresses = { picture: (key) => `https://nowhere.invalid/${key}`, article: (path) => `https://nowhere.invalid/${path}` };

/** The release file. Throws a `ZodError` when the content cannot be shown to people. */
export function buildRelease(content: LiveContent, number: number, addresses?: Addresses): Release {
  const release = assemble(content, number, addresses);
  // What comes next relies on the shape of the guides and updates.
  z.strictObject({ flows: z.array(flowSchema), updates: z.array(productUpdateSchema) }).parse({ flows: release.flows, updates: release.updates });
  release.flows = withoutDeadLinks(release.flows);
  const live = new Set(release.flows.map(({ id }) => id));
  release.updates = release.updates.map((update) => ({ ...update, blocks: dropButtons(update.blocks, live) }));
  // A dropped link takes its own texts with it.
  return releaseSchema.parse(withKnownTexts(release));
}

/** Everything that is live, with links to paused guides still in it. */
export function assemble(content: LiveContent, number: number, addresses = NOWHERE): Release {
  const { theme, maxPerDay, hoursBetween, languages, guides, updates, articles } = content;
  const main = languages.find(({ isMain }) => isMain) ?? { code: 'en', direction: 'ltr' };
  return withKnownTexts({
    schemaVersion: 1,
    number,
    theme,
    frequency: { ...(maxPerDay !== null && { maxPerDay }), ...(hoursBetween !== null && { hoursBetween }) },
    languages: {
      main: { code: main.code, direction: main.direction },
      translations: languages
        .filter(({ code, isMain }) => !isMain && code !== main.code)
        .map(({ code, direction }) => ({ code, direction, texts: Object.assign({}, ...[...guides, ...updates, ...articles].map(({ translations }) => translations[code])) as Record<string, string> })),
    },
    flows: guides.map(({ id, type, version, body }) => ({ id, type, version, targeting: body.targeting, content: body.content }) as Flow),
    updates: updates.map((update) => toProductUpdate(update, addresses.picture)),
    articles: articleIndex(content, main.code, addresses.article),
  });
}

/** A translation can be of a text that is gone. */
function withKnownTexts(release: Release): Release {
  const translations = release.languages.translations.map(({ texts, ...language }) => ({
    ...language,
    texts: Object.fromEntries(Object.entries(texts).filter(([key]) => isTranslatable(release, key))),
  }));
  return { ...release, languages: { ...release.languages, translations } };
}

/**
 * Takes out every link to a guide that is not live, such as a paused one. A checklist or a resource center that is left
 * with nothing is taken out too, and then the links to that one.
 */
function withoutDeadLinks(flows: Flow[]): Flow[] {
  const live = new Set(flows.map(({ id }) => id));
  const kept = flows.map((flow) => dropLinks(flow, live)).filter((flow) => flow !== undefined);
  return kept.length === flows.length ? kept : withoutDeadLinks(kept);
}

function dropLinks(flow: Flow, live: Set<string>): Flow | undefined {
  switch (flow.type) {
    case 'tour': {
      const steps = flow.content.steps.map((step) => {
        const needsButton = step.advance.type === 'button' || step.onMissing === 'center';
        return { ...step, blocks: dropButtons(step.blocks, live, (blocks) => !needsButton || hasWayOn(blocks)) };
      });
      return { ...flow, content: { ...flow.content, steps } };
    }
    case 'announcement': {
      const { content } = flow;
      const canClose = content.format === 'banner' || content.dismissible;
      return { ...flow, content: { ...content, blocks: dropButtons(content.blocks, live, (blocks) => canClose || hasButton(blocks, 'done', 'close', 'start_flow')) } };
    }
    case 'hotspot': {
      const hotspots = flow.content.hotspots.map((hotspot) => ({ ...hotspot, blocks: dropButtons(hotspot.blocks, live) }));
      return { ...flow, content: { ...flow.content, hotspots } };
    }
    case 'checklist': {
      const items = flow.content.items.filter(
        ({ action, doneWhen }) =>
          (action.type !== 'start_flow' || live.has(action.flowId)) && (doneWhen.type !== 'flow_completed' || live.has(doneWhen.flowId)),
      );
      return items.length > 0 ? { ...flow, content: { ...flow.content, items } } : undefined;
    }
    case 'resource_center': {
      const sections = flow.content.sections
        .map((section) => (section.type === 'flows' ? { ...section, items: section.items.filter(({ flowId }) => live.has(flowId)) } : section))
        .filter((section) => (section.type === 'flows' ? section.items.length > 0 : section.type !== 'checklist' || live.has(section.flowId)));
      return sections.length > 0 ? { ...flow, content: { ...flow.content, sections } } : undefined;
    }
    case 'survey':
      return flow;
  }
}

/** Where people would be stuck without the button, it stays and only closes. */
function dropButtons(blocks: Block[], live: Set<string>, isEnough: (blocks: Block[]) => boolean = () => true): Block[] {
  const isDead = (block: Block) => block.type === 'button' && block.action.type === 'start_flow' && !live.has(block.action.flowId);
  const rest = blocks.filter((block) => !isDead(block));
  if (rest.length > 0 && isEnough(rest)) return rest;
  return blocks.map((block) => (isDead(block) ? ({ ...block, action: { type: 'close' } } as Block) : block));
}
