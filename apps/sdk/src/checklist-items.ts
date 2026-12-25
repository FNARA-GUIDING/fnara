import type { ChecklistFlow, ChecklistItem, Release } from '@fnara/contracts';
import type { FlowEventInput } from './events.js';
import type { FindElement } from './finder.js';
import { guard } from './guard.js';
import type { ProgressStore } from './progress.js';

interface Parts {
  progress: ProgressStore;
  find: FindElement;
  report(flowId: string, event: FlowEventInput): void;
  /** Items of this checklist were finished, here or in another browser. */
  changed(flowId: string): void;
}

/**
 * Ticks off checklist items, also while the list is closed, not on this page, or was never shown.
 *
 * What was finished before the person ever saw the list is only remembered. It is reported once the list shows: the
 * results of a checklist are about people who had it.
 */
export function watchChecklists(release: Release, { progress, find, report, changed }: Parts) {
  const lists = release.flows.filter((flow): flow is ChecklistFlow => flow.type === 'checklist');

  /** Brings items, reports and the state of each list in line with what is known. */
  function refresh(): void {
    for (const { id, content } of lists) {
      const before = JSON.stringify(progress.items(id));
      for (const { id: itemId, doneWhen } of content.items) {
        const isDone = doneWhen.type === 'flow_completed' && progress.read().flows[doneWhen.flowId]?.state === 'completed';
        if (isDone && !(itemId in progress.items(id))) progress.tick(id, itemId, false);
      }
      if (progress.read().flows[id]) {
        for (const { id: itemId } of content.items) {
          if (progress.items(id)[itemId] !== false) continue;
          progress.tick(id, itemId, true);
          report(id, { type: 'checklist_item_completed', itemId });
        }
        const isFinished = content.items.every((item) => item.id in progress.items(id));
        // Another list may wait for this one: reporting it comes back in here.
        if (isFinished && progress.read().flows[id]?.state !== 'completed') report(id, { type: 'guide_completed' });
      }
      if (JSON.stringify(progress.items(id)) !== before) changed(id);
    }
  }

  function tick(isDone: (item: ChecklistItem) => boolean, only?: string): void {
    let found = false;
    for (const { id, content } of lists) {
      if (only !== undefined && only !== id) continue;
      for (const item of content.items) {
        if (item.id in progress.items(id) || !isDone(item)) continue;
        progress.tick(id, item.id, false);
        found = true;
        changed(id);
      }
    }
    if (found) refresh();
  }

  if (lists.some(({ content }) => content.items.some(({ doneWhen }) => doneWhen.type === 'element_clicked'))) {
    // In the capture phase: the page may stop the event, or remove the element.
    addEventListener('click', guard((event: MouseEvent) => {
      const path = event.composedPath();
      tick(({ doneWhen }) => {
        const element = doneWhen.type === 'element_clicked' && find(doneWhen.element);
        return !!element && path.includes(element);
      });
    }), true);
  }

  return {
    refresh,
    /** The app reported an event. */
    event: (name: string) => tick(({ doneWhen }) => doneWhen.type === 'event' && doneWhen.name === name),
    /** The person clicked an item of the list. */
    clicked: (flowId: string, itemId: string) => tick(({ id, doneWhen }) => id === itemId && doneWhen.type === 'item_clicked', flowId),
  };
}
