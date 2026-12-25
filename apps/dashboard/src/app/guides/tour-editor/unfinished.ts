import type { Block, GuideListItem, PublishProblem, TourStep } from '@fnara/contracts';
import type { LinkTarget } from '@fnara/contracts/schemas';
import { stepProblems } from './step-settings/step-problems';

/** The guides that a step can start, as far as a mark is concerned. */
export const linkTargets = (guides: GuideListItem[]): Map<string, LinkTarget> =>
  // One that is not published yet can be published together with this one, so it marks nothing.
  new Map(guides.map(({ id, name, stage }) => [id, { name, stage: stage === 'draft' ? 'published' : stage }]));

/** The elements of a step, by the path to each one, with what its field is called. */
const ELEMENTS = {
  element: { label: 'Element', of: (step: TourStep) => step.element },
  'reveal.element': { label: 'What to open', of: (step: TourStep) => step.reveal?.element },
  'skipWhen.element': { label: 'Element to look for', of: (step: TourStep) => step.skipWhen?.element },
};

const BLOCKS: Record<Block['type'], string> = { heading: 'Title', text: 'Text', image: 'Picture', video: 'Video', button: 'Button', divider: 'Divider' };

/** Which field of the step a path leads to. */
function fieldAt(step: TourStep, path: string): string | undefined {
  const [, index, rest] = /^blocks\.(\d+)(?:\.(.+))?$/.exec(path) ?? [];
  if (index === undefined) return ELEMENTS[path as keyof typeof ELEMENTS]?.label;
  if (rest === 'action.url') return 'Page';
  if (rest === 'action.flowId') return 'Guide';
  const type = step.blocks[Number(index)]?.type;
  return type && BLOCKS[type];
}

/** A field that is on the page says this already, in the settings of the step or in the block that is open. */
function isSaidAtAField(step: TourStep, { path, message }: PublishProblem, openBlock: string | null): boolean {
  const together = stepProblems(step);
  if ((path === 'element' && message === together.element) || (path === 'blocks' && message === together.blocks)) return true;
  // The hint under an empty element field says that the guide cannot be published without it.
  const element = ELEMENTS[path as keyof typeof ELEMENTS]?.of(step);
  if (element && element.selectors.every(({ value }) => !value.trim())) return true;
  // A wrong address shows under its field. An empty one only has a hint.
  const [, index, address] = /^blocks\.(\d+)\.(url|action\.url)$/.exec(path) ?? [];
  const block = index === undefined ? undefined : step.blocks[Number(index)];
  if (!block || block.id !== openBlock) return false;
  if (address === 'url') return block.type === 'video' && block.url !== '';
  return block.type === 'button' && block.action.type === 'open_page' && block.action.url !== '';
}

/** What is still missing in a step, one line each, in the words of the check before publishing. */
export function unfinishedLines(step: TourStep, problems: PublishProblem[], openBlock: string | null): string[] {
  const lines = problems
    .filter((problem) => !isSaidAtAField(step, problem, openBlock))
    .map((problem) => {
      const field = fieldAt(step, problem.path);
      return field ? `${field}: ${problem.message}` : problem.message;
    });
  return [...new Set(lines)];
}
