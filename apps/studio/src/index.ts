/** Studio entry. The SDK loads this file only for a member with a studio link or session, and calls `start`. */
import type { StudioStart } from '@fnara/contracts';
import { createBar } from './bar.js';
import { createPicker } from './picker.js';
import { CHECK_MS, createSession } from './session.js';

/** Fills the time left, often enough to be right within a few seconds. */
const TICK_MS = 5000;
/** A dialog of the site can open at any time, and the bar has to go in there. */
const PLACE_MS = 200;

let started = false;

export function start(options: StudioStart): void {
  if (started) return;
  started = true;
  const run = () => open(options);
  // The script can run before the page has a `body`.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
  else run();
}

function open(options: StudioStart): void {
  let bar: ReturnType<typeof createBar> | undefined;
  let picker: ReturnType<typeof createPicker> | undefined;
  let shown: Parameters<ReturnType<typeof createBar>['show']>[0] | undefined;
  const session = createSession(
    options,
    (state) => {
      shown = state;
      bar ??= createBar({ onRetry: () => session.retry(), onClose: () => (shown?.name.startsWith('left') ? dismiss() : session.close()) });
      picker ??= createPicker(bar, session.save);
      bar.show(state);
      picker.enable(state.name === 'active');
    },
    // The simplest way back to the page with its guides. It keeps the address, the site's fragment included.
    () => location.reload(),
  );
  const ticking = setInterval(() => {
    void session.tick();
    if (shown?.name === 'active') bar?.show(shown);
  }, TICK_MS);
  const placing = setInterval(() => bar?.restore(), PLACE_MS);
  const checking = setInterval(() => document.visibilityState === 'visible' && void session.check(), CHECK_MS);
  /** Ends the listeners, when the studio is gone from the page. */
  const gone = new AbortController();
  const dismiss = () => {
    clearInterval(ticking);
    clearInterval(placing);
    clearInterval(checking);
    gone.abort();
    picker?.stop();
    bar?.remove();
  };
  void session.open();
  const { signal } = gone;
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void session.check(), { signal });
  addEventListener('pageshow', ({ persisted }) => persisted && void session.restored(), { signal });
}
