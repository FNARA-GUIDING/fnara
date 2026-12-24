import type { ElementTarget, TourStep } from '@fnara/contracts';
import { isVisible, type FindElement, type waitForElement } from './finder.js';
import { guard } from './guard.js';

/** At least. Longer when a look takes long, so a big page stays responsive. */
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
  /** The SDK clicked an element of the site. */
  onClick?: () => void;
}

/** Waits until the element is on the page and visible. Undefined after the time limit, and once the signal aborts. */
export async function locate(target: ElementTarget, options: LocateOptions): Promise<Element | undefined> {
  const { find, waitFor, timeoutMs, signal, reveal, onClick } = options;
  const until = Date.now() + timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const open = ({ action, element }: NonNullable<typeof reveal>) => {
    const from = performance.now();
    const holder = isVisible(find(target)) ? null : find(element);
    const lookMs = performance.now() - from;
    if (holder && action === 'click') {
      onClick?.();
      return (holder as HTMLElement).click();
    }
    timer = setTimeout(guard(() => open({ action, element })), Math.max(REVEAL_EVERY_MS, 5 * lookMs));
    if (holder) hover(holder);
  };
  try {
    if (reveal) open(reveal);
    for (;;) {
      const left = until - Date.now();
      const from = performance.now();
      const waiting = waitFor(target, { timeoutMs: Math.max(0, Math.min(left, ONE_WAIT_MS)), signal });
      // Its first look is done by now.
      const lookMs = performance.now() - from;
      const { element } = await waiting;
      if (signal.aborted) return undefined;
      if (isVisible(element)) return element;
      if (left <= 0) return undefined;
      await sleep(Math.min(left, Math.max(LOOK_AGAIN_MS, 5 * lookMs)));
    }
  } finally {
    clearTimeout(timer);
  }
}
