import type { z } from 'zod';
import type { FlowType } from '../flows.js';
import type { GuideStage } from '../guides.js';
import type { PublishProblem } from '../publishing.js';
import { finishedArticleSchema } from './articles.js';
import { tourStepSchema } from './flows.js';
import { finishedGuideSchemas } from './guides.js';
import { finishedUpdateSchema } from './updates.js';

/** A guide that a draft can link to. */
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

/** What stops one draft from being published. `targets` holds every guide of the project, with the stage it has after publishing. */
export const draftProblems = (type: FlowType | 'article' | 'update', draft: unknown, targets: Map<string, LinkTarget>): PublishProblem[] => problemsIn(FINISHED[type], draft, targets);

/**
 * The same for one step of a tour, with paths inside the step, for an editor that marks each step by itself.
 * Without `targets`, such as while the list of guides loads, links are not looked at.
 */
export const stepDraftProblems = (step: unknown, targets?: Map<string, LinkTarget>): PublishProblem[] => problemsIn(tourStepSchema, step, targets);

function problemsIn(schema: z.ZodType, draft: unknown, targets: Map<string, LinkTarget> | undefined): PublishProblem[] {
  const problems: PublishProblem[] = [];
  /** Elements that are reported as a whole. */
  const elements: string[] = [];
  walk(draft, [], (value, path) => {
    const message = elementProblem(value);
    if (message) {
      elements.push(path.join('.'));
      problems.push({ path: path.join('.'), message });
    }
    if (targets && typeof value.flowId === 'string') {
      const link = linkProblem(targets.get(value.flowId));
      if (link) problems.push({ path: [...path, 'flowId'].join('.'), message: link });
    }
  });
  const { error } = schema.safeParse(draft);
  for (const issue of error?.issues ?? []) {
    const path = issue.path.join('.');
    if (!elements.some((element) => path.startsWith(`${element}.`))) problems.push({ path, message: issueWording(issue) });
  }
  return problems;
}

/** An element that was never filled in, or one that was picked and is lost. */
function elementProblem({ selectors, grade }: Record<string, unknown>): string | undefined {
  if (!Array.isArray(selectors) || typeof grade !== 'string') return undefined;
  if (selectors.every((selector: { value?: unknown } | null) => !String(selector?.value ?? '').trim())) return 'No element is chosen yet.';
  return grade === 'missing' ? 'The element was not found on the page. Pick it again.' : undefined;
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

/** What Zod found, in the words of the dashboard. */
export function issueWording(issue: z.core.$ZodIssue): string {
  const list = issue.code === 'too_small' && issue.origin === 'array' ? EMPTY_LISTS[String(issue.path.at(-1))] : undefined;
  return list ?? issue.message;
}
