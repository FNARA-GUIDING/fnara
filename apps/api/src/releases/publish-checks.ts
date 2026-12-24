import type { FlowType, GuideStage, ItemProblems, PublishProblem } from '@fnara/contracts';
import { articleFileSchema, finishedArticleSchema, finishedGuideSchemas, finishedUpdateSchema, releaseSchema } from '@fnara/contracts/schemas';
import type { z } from 'zod';
import { articleFile, type ArticleVersion } from '../articles/article-files.js';
import { assemble, type LiveContent } from './release-builder.js';

export interface LinkTarget {
  name: string;
  stage: GuideStage;
}

const EMPTY_LISTS: Record<string, string> = {
  steps: 'Add a step.',
  questions: 'Add a question.',
  hotspots: 'Add a hotspot.',
  items: 'Add an item.',
  sections: 'Add a section.',
  options: 'Add at least two answers.',
  blocks: 'This is empty. Add a text, a picture or a button.',
  selectors: 'Pick the element on the page.',
};

/** The rest of an update is in columns, where it is always right. */
const FINISHED = { ...finishedGuideSchemas, article: finishedArticleSchema, update: finishedUpdateSchema.pick({ title: true, summary: true, blocks: true }) };

/** What is wrong with one draft. `targets` holds every guide of the project, with the stage it has after publishing. */
export function draftProblems(type: FlowType | 'article' | 'update', draft: unknown, targets: Map<string, LinkTarget>): PublishProblem[] {
  const problems: PublishProblem[] = [];
  const missing: string[] = [];
  walk(draft, [], (value, path) => {
    if (value.grade === 'missing' && Array.isArray(value.selectors)) {
      missing.push(path.join('.'));
      problems.push({ path: path.join('.'), message: 'The element was not found on the page. Pick it again.' });
    }
    if (typeof value.flowId === 'string') {
      const message = linkProblem(targets.get(value.flowId));
      if (message) problems.push({ path: [...path, 'flowId'].join('.'), message });
    }
  });
  const { error } = FINISHED[type].safeParse(draft);
  for (const issue of error?.issues ?? []) {
    const path = issue.path.join('.');
    if (!missing.some((element) => path.startsWith(`${element}.`))) problems.push({ path, message: wording(issue) });
  }
  return problems;
}

function walk(value: unknown, path: PropertyKey[], visit: (value: Record<string, unknown>, path: PropertyKey[]) => void): void {
  if (typeof value !== 'object' || value === null) return;
  visit(value as Record<string, unknown>, path);
  for (const [key, child] of Object.entries(value)) walk(child, [...path, key], visit);
}

/** A paused target is fine: the release leaves the link out until it is resumed. */
function linkProblem(target: LinkTarget | undefined): string | undefined {
  if (!target) return 'This starts a guide that was deleted. Choose another one.';
  if (target.stage === 'draft') return `This starts "${target.name}", which is not published. Publish it too, or choose another guide.`;
  if (target.stage === 'archived') return `This starts "${target.name}", which is archived. Choose another guide.`;
  return undefined;
}

function wording(issue: z.core.$ZodIssue): string {
  const list = issue.code === 'too_small' && issue.origin === 'array' ? EMPTY_LISTS[String(issue.path.at(-1))] : undefined;
  return list ?? issue.message;
}

/** What is wrong between everything that is live together. `changed`: the ones to blame when it is not about one guide. */
export function contentProblems(content: LiveContent, changed: string[]): ItemProblems[] {
  const { guides, updates, articles } = content;
  const all = [
    ...guides.map((guide) => ({ ...guide, texts: `flows.${guide.id}.` })),
    ...updates.map((update) => ({ ...update, texts: `updates.${update.id}.` })),
    ...articles.map((article) => ({ ...article, texts: `articles.items.${article.id}.` })),
  ];
  const items = new Map<string, ItemProblems>();
  const add = ({ id, name }: { id: string; name: string }, path: PropertyKey[], message: string) => {
    if (!items.has(id)) items.set(id, { itemId: id, name, problems: [] });
    items.get(id)!.problems.push({ path: path.join('.'), message });
  };

  const centers = guides.filter(({ type }) => type === 'resource_center');
  for (const center of centers.filter(({ id }) => changed.includes(id))) {
    const other = centers.find((one) => one !== center);
    if (other) add(center, [], `Only one resource center can be live, and "${other.name}" is one too. Pause one of them.`);
  }

  // The number is not known yet, and any will do.
  const release = assemble(content, 1);
  const live = new Set(guides.map(({ id }) => id));
  for (const issue of releaseSchema.safeParse(release).error?.issues ?? []) {
    const { path } = issue;
    // The builder takes out links to paused guides. Each draft was checked for the others.
    if (path.at(-1) === 'flowId' && !live.has(valueAt(release, path) as string)) continue;
    const [top, index] = path;
    if (top === 'flows' && typeof index === 'number') add(guides[index]!, path.slice(2), wording(issue));
    else if (top === 'updates' && typeof index === 'number') add(updates[index]!, path.slice(2), wording(issue));
    else if (top === 'articles' && index === 'items' && typeof path[2] === 'number') add(articles[path[2]]!, path.slice(3), wording(issue));
    // `languages.translations.0.texts.flows.<id>.content...`
    else if (top === 'languages') all.filter(({ texts }) => String(path[4]).startsWith(texts)).forEach((item) => add(item, [], `A translation is wrong: ${wording(issue)}`));
    else if (centers.length < 2) all.filter(({ id }) => changed.includes(id)).forEach((item) => add(item, [], wording(issue)));
  }
  return [...items.values()];
}

/** What is wrong with the files that this version of an article gives, one for each language. */
export function articleProblems({ itemId, body, translations }: ArticleVersion): PublishProblem[] {
  const inFile = (texts?: Record<string, string>) => articleFileSchema.safeParse(articleFile(itemId, body, texts)).error?.issues ?? [];
  return [
    ...inFile().map((issue) => ({ path: issue.path.join('.'), message: wording(issue) })),
    ...Object.values(translations).flatMap(inFile).map((issue) => ({ path: issue.path.join('.'), message: `A translation is wrong: ${wording(issue)}` })),
  ];
}

const valueAt = (value: unknown, path: PropertyKey[]) => path.reduce((inside, key) => (inside as Record<PropertyKey, unknown> | undefined)?.[key], value);
