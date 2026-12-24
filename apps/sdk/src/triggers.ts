import type { ElementTarget, Flow } from '@fnara/contracts';
import type { FindElement } from './finder.js';
import { guard } from './guard.js';

/** A page can change many times a second. Look for elements at most this often, and less often when a look takes long. */
const LOOK_EVERY_MS = 200;

interface Triggers {
  flows: Flow[];
  find: FindElement;
  /** Cheap check first: is the element all this flow waits for? */
  isReady(flow: Flow, type: 'click' | 'element'): boolean;
  start(flows: Flow[], type: 'click' | 'element'): void;
}

const isVisible = (element: Element) => element.getClientRects().length > 0;

/**
 * Starts flows on a click or when an element appears. Lives as long as the page.
 * Touches the page only when the release has such flows. Returns a function that looks for the elements now.
 */
export function watchTriggers({ flows, find, isReady, start }: Triggers): () => void {
  function run(type: 'click' | 'element', matches: (element: Element) => boolean): void {
    const hit = flows.filter((flow) => {
      const { trigger } = flow.targeting;
      if (trigger.type !== type || !isReady(flow, type)) return false;
      const element = find((trigger as { element: ElementTarget }).element);
      return element !== null && matches(element);
    });
    if (hit.length) start(hit, type);
  }
  const has = (type: string) => flows.some((flow) => flow.targeting.trigger.type === type);
  let lastLookMs = 0;
  const look = guard(() => {
    const from = performance.now();
    run('element', isVisible);
    lastLookMs = performance.now() - from;
  });

  if (has('click')) {
    // In the capture phase: the page may stop the event, or remove the element.
    addEventListener('click', guard((event: MouseEvent) => run('click', (element) => event.composedPath().includes(element))), true);
  }
  if (!has('element')) return () => {};

  let timer: ReturnType<typeof setTimeout> | undefined;
  new MutationObserver(() => {
    timer ??= setTimeout(() => {
      timer = undefined;
      look();
    }, Math.max(LOOK_EVERY_MS, 5 * lastLookMs));
  }).observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
  return look;
}
