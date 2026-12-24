import type { ChecklistItem, FlowProgress, Release } from '@fnara/contracts';
import fixture from '@fnara/contracts/fixtures/release.json';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchChecklists } from './checklist-items.js';
import type { FlowEventInput } from './events.js';
import { findElement } from './finder.js';
import { createProgressStore } from './progress.js';

const base = fixture as Release;
const list = base.flows.find((flow) => flow.type === 'checklist')!;
const item = (id: string, doneWhen: ChecklistItem['doneWhen']): ChecklistItem => ({ id, title: id, action: { type: 'none' }, doneWhen });
const flow = (id: string, items: ChecklistItem[]) => ({ ...list, id, content: { ...list.content, items } }) as typeof list;

let progress: ReturnType<typeof createProgressStore>;
let reported: string[];
const changed = vi.fn();

function watch(...flows: (typeof list)[]) {
  const watcher = watchChecklists({ ...base, flows }, { progress, find: findElement, changed, report });
  // Like the core.
  function report(flowId: string, event: FlowEventInput): void {
    reported.push(`${flowId} ${event.type}${'itemId' in event ? ` ${event.itemId}` : ''}`);
    progress.record(flowId, event.type, Date.now());
    if (event.type === 'guide_shown' || event.type === 'guide_completed') watcher.refresh();
  }
  return { ...watcher, report };
}
const done = (id = 'list') => Object.keys(progress.items(id));
const answer = (more: Partial<FlowProgress> = {}): FlowProgress => ({ flowId: 'list', state: 'started', stepId: null, completedItems: [], timesShown: 1, lastShownAt: Date.now(), ...more });

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  document.body.innerHTML = '<button id="go"><b>Go</b></button>';
  progress = createProgressStore('pk');
  progress.identify('me');
  reported = [];
});
afterEach(() => vi.useRealTimers());

it('remembers what was done before the list showed, and reports it when it shows', () => {
  const lists = watch(flow('list', [item('a', { type: 'event', name: 'paid' }), item('b', { type: 'item_clicked' })]));
  lists.event('other');
  expect(done()).toEqual([]);
  lists.event('paid');
  lists.event('paid');
  expect(done()).toEqual(['a']);
  expect(reported).toEqual([]);
  expect(createProgressStore('pk').items('list')).toEqual({ a: false });
  lists.report('list', { type: 'guide_shown' });
  expect(reported).toEqual(['list guide_shown', 'list checklist_item_completed a']);
  lists.clicked('list', 'a');
  lists.clicked('other', 'b');
  expect(done()).toEqual(['a']);
  lists.clicked('list', 'b');
  expect(reported.slice(2)).toEqual(['list checklist_item_completed b', 'list guide_completed']);
});

it('ticks off a guide that was finished, here or in another browser, and lists that wait for a list', () => {
  progress.record('tour', 'guide_shown', Date.now());
  progress.record('outer', 'guide_shown', Date.now());
  progress.record('list', 'guide_shown', Date.now());
  const lists = watch(flow('outer', [item('list', { type: 'flow_completed', flowId: 'list' })]), flow('list', [item('tour', { type: 'flow_completed', flowId: 'tour' })]));
  lists.refresh();
  expect(reported).toEqual([]);
  progress.merge('me', [answer({ flowId: 'tour', state: 'completed' }), answer(), answer({ flowId: 'outer' })], new Set(), {}, Date.now());
  lists.refresh();
  expect(reported).toEqual(['list checklist_item_completed tour', 'list guide_completed', 'outer checklist_item_completed list', 'outer guide_completed']);
  lists.refresh();
  expect(reported).toHaveLength(4);
});

it('ticks off an element when it is clicked, also when the site stops the click', () => {
  const lists = watch(flow('list', [item('a', { type: 'element_clicked', element: { selectors: [{ kind: 'css', value: '#go' }], grade: 'stable' } })]));
  lists.report('list', { type: 'guide_shown' });
  document.body.click();
  expect(done()).toEqual([]);
  document.querySelector('#go')!.addEventListener('click', (event) => event.stopPropagation());
  document.querySelector<HTMLElement>('#go b')!.click();
  expect(done()).toEqual(['a']);
  expect(changed).toHaveBeenCalledWith('list');
});

it('takes in what was finished elsewhere without reporting it again', () => {
  const lists = watch(flow('list', [item('a', { type: 'event', name: 'x' }), item('b', { type: 'event', name: 'y' })]));
  lists.event('y');
  progress.merge('me', [answer({ completedItems: ['a'] })], new Set(), {}, Date.now());
  lists.refresh();
  expect(done()).toEqual(['b', 'a']);
  // Seen in the other browser, so what only this one knew is told now.
  expect(reported).toEqual(['list checklist_item_completed b', 'list guide_completed']);
});

it('forgets the items when someone resets the guide, but not those that wait for the first showing', () => {
  vi.useFakeTimers();
  const lists = watch(flow('list', [item('a', { type: 'event', name: 'x' }), item('b', { type: 'event', name: 'y' })]), flow('new', [item('c', { type: 'event', name: 'x' }), item('d', { type: 'event', name: 'z' })]));
  progress.merge('me', [answer({ completedItems: ['a'] })], new Set(), {}, Date.now());
  lists.event('x');
  vi.advanceTimersByTime(5 * 60_000);
  progress.merge('me', [], new Set(), {}, Date.now());
  expect(done()).toEqual([]);
  expect(done('new')).toEqual(['c']);
});

it('does not keep the items of another person', () => {
  watch(flow('list', [item('a', { type: 'event', name: 'x' })])).event('x');
  progress.identify('someone else');
  expect(done()).toEqual([]);
});
