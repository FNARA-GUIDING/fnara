import type { ChecklistItem } from '@fnara/contracts';
import { checklistItemSchema } from '@fnara/contracts/schemas';
import { itemProblem, newItem } from './items';

const item = (change: Partial<ChecklistItem> = {}): ChecklistItem => ({ ...newItem(), title: 'Add a boat', ...change });
const guides = [
  { id: 'live', name: 'Tour', stage: 'published' as const },
  { id: 'draft', name: 'Draft', stage: 'draft' as const },
  { id: 'paused', name: 'Paused', stage: 'paused' as const },
];

it('says what is missing, exactly when the item could not be published', () => {
  const cases: [ChecklistItem, string | undefined][] = [
    [newItem(), 'Title is empty'],
    [item(), undefined],
    [item({ action: { type: 'open_page', url: '', newTab: false } }), 'No page yet'],
    [item({ action: { type: 'open_page', url: 'bookings', newTab: false } }), 'Page address is wrong'],
    [item({ action: { type: 'open_page', url: '/bookings', newTab: false } }), undefined],
    [item({ action: { type: 'start_flow', flowId: '' } }), 'No guide chosen'],
    [item({ doneWhen: { type: 'event', name: ' ' } }), 'No event yet'],
    [item({ doneWhen: { type: 'element_clicked', element: { selectors: [], grade: 'missing' } } }), 'No element yet'],
  ];
  for (const [one, problem] of cases) {
    expect(itemProblem(one)).toBe(problem);
    expect(checklistItemSchema.safeParse(one).success).toBe(problem === undefined);
  }
});

it('says when a linked guide cannot start, the worst first', () => {
  const linked = (start: string, wait: string) => item({ action: { type: 'start_flow', flowId: start }, doneWhen: { type: 'flow_completed', flowId: wait } });
  expect(itemProblem(linked('live', 'live'), guides)).toBeUndefined();
  expect(itemProblem(linked('paused', 'live'), guides)).toBe('Guide is paused');
  expect(itemProblem(linked('paused', 'draft'), guides)).toBe('Guide not published');
  expect(itemProblem(linked('live', 'gone'), guides)).toBe('Guide was deleted');
  // The list of guides is not there yet.
  expect(itemProblem(linked('gone', 'gone'))).toBeUndefined();
});
