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
      // Each read goes through the keys of the site, so not one for each item.
      const { flows, items: known = {} } = progress.read();
      const before = JSON.stringify(known[id] ?? {});
      for (const { id: itemId, doneWhen } of content.items) {
        const isDone = doneWhen.type === 'flow_completed' && flows[doneWhen.flowId]?.state === 'completed';
        if (isDone && !(itemId in (known[id] ?? {}))) progress.tick(id, itemId, false);
      }
      if (flows[id]) {
        const items = progress.items(id);
        for (const { id: itemId } of content.items) {
          if (items[itemId] !== false) continue;
          progress.tick(id, itemId, true);
          report(id, { type: 'checklist_item_completed', itemId });
        }
        const isFinished = content.items.every((item) => item.id in items);
        // Another list may wait for this one: reporting it comes back in here.
        if (isFinished && flows[id].state !== 'completed') report(id, { type: 'guide_completed' });
      }
      if (JSON.stringify(progress.items(id)) !== before) changed(id);
    }
  }

  function tick(isDone: (item: ChecklistItem) => boolean, only?: string): void {
    let found = false;
    for (const { id, content } of lists) {
      if (only !== undefined && only !== id) continue;
      for (const item of content.items) {
        // Asked first: reading the progress costs more, and most items do not match.
        if (!isDone(item) || item.id in progress.items(id)) continue;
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
