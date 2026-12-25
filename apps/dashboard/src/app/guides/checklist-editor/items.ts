import type { ChecklistItem, GuideSummary } from '@fnara/contracts';
import { checklistItemSchema } from '@fnara/contracts/schemas';
import { newId } from '../../core/new-id';
import { targetName } from '../../ui/element-input/target-name';
import { linkProblem } from '../guide-link/link-problem';

/** The most that `checklistContentSchema` takes. */
export const MAX_ITEMS = 30;

export const newItem = (): ChecklistItem => ({ id: newId(), title: '', action: { type: 'none' }, doneWhen: { type: 'item_clicked' } });
/** An old draft can have an item that lacks a part. */
export const complete = (item: ChecklistItem): ChecklistItem => ({ ...newItem(), ...item });
export const copyItem = (item: ChecklistItem): ChecklistItem => ({ ...structuredClone(item), id: newId() });
export const itemName = ({ title }: ChecklistItem): string => title?.trim() || 'No title yet';

/** In a few words, what stops it from being published, or from being shown. Without `guides`, links are not checked. */
export function itemProblem(item: ChecklistItem, guides?: Pick<GuideSummary, 'id' | 'name' | 'stage'>[]): string | undefined {
  const { action, doneWhen } = complete(item);
  const issues = checklistItemSchema.safeParse(item).error?.issues ?? [];
  const isAbout = (field: string) => issues.some(({ path }) => path[0] === field);
  if (isAbout('title')) return 'Title is empty';
  if (action.type === 'open_page' && isAbout('action')) return action.url ? 'Page address is wrong' : 'No page yet';
  if (doneWhen.type === 'event' && isAbout('doneWhen')) return 'No event yet';
  if (doneWhen.type === 'element_clicked' && isAbout('doneWhen')) return targetName(doneWhen.element) ? 'Element not finished' : 'No element yet';
  const links = [action.type === 'start_flow' && action.flowId, doneWhen.type === 'flow_completed' && doneWhen.flowId].filter((id) => id !== false);
  // One that is only empty needs no list of guides.
  const problems = links.map((id) => (!id || guides ? linkProblem(id, guides ?? []) : undefined)).filter((problem) => problem !== undefined);
  return (problems.find(({ allowed }) => !allowed) ?? problems[0])?.short ?? (issues.length ? 'Not finished' : undefined);
}
