import type { ElementTarget, TourStep } from '@fnara/contracts';
import { isVisible, type FindElement, type waitForElement } from './finder.js';
import { guard } from './guard.js';

const LOOK_AGAIN_MS = 100;
const REVEAL_EVERY_MS = 250;
/** One wait of the finder. It holds a weaker match back for so long. */
const ONE_WAIT_MS = 5000;

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The events a mouse would send. A menu that opens with CSS alone does not react to these. */
function hover(element: Element): void {
  const { left, top, width, height } = element.getBoundingClientRect();
  const at = { composed: true, cancelable: true, clientX: left + width / 2, clientY: top + height / 2 };
  for (const type of ['over', 'enter', 'move']) {
    const init = { ...at, bubbles: type !== 'enter' };
    element.dispatchEvent(new PointerEvent(`pointer${type}`, init));
    element.dispatchEvent(new MouseEvent(`mouse${type}`, init));
  }
}

interface LocateOptions {
  find: FindElement;
  waitFor: typeof waitForElement;
  timeoutMs: number;
  signal: AbortSignal;
  /** Opened as long as the element is not visible. Hovered again and again, because menus close by themselves. Clicked once. */
  reveal?: TourStep['reveal'];
}

/** Waits until the element is on the page and visible. Undefined after the time limit, and once the signal aborts. */
export async function locate(target: ElementTarget, options: LocateOptions): Promise<Element | undefined> {
  const { find, waitFor, timeoutMs, signal, reveal } = options;
  const until = Date.now() + timeoutMs;
  let timer: ReturnType<typeof setInterval> | undefined;
  const open = () => {
    if (!reveal || isVisible(find(target))) return;
    const holder = find(reveal.element);
    if (!holder) return;
    if (reveal.action === 'hover') return hover(holder);
    clearInterval(timer);
    (holder as HTMLElement).click();
  };
  if (reveal) timer = setInterval(guard(open), REVEAL_EVERY_MS);
  try {
    open();
    for (;;) {
      const left = until - Date.now();
      const { element } = await waitFor(target, { timeoutMs: Math.max(0, Math.min(left, ONE_WAIT_MS)), signal });
      if (signal.aborted) return undefined;
      if (isVisible(element)) return element;
      if (left <= 0) return undefined;
      await sleep(LOOK_AGAIN_MS);
    }
  } finally {
    clearInterval(timer);
  }
}
