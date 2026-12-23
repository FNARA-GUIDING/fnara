import { guard } from './guard.js';

/** Calls back when the address changes without a page load. Lives as long as the page, so there is no undo. */
export function watchRoute(onChange: () => void): void {
  let last = location.href;
  const check = guard(() => {
    if (location.href === last) return;
    last = location.href;
    onChange();
  });
  // After the host's own work: its router is not slowed down, and several changes in a row count once.
  const later = () => void setTimeout(check);

  addEventListener('popstate', later);
  addEventListener('hashchange', later);
  // Last: this throws when the host froze `history`, and the listeners above still work then.
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = history[name];
    history[name] = function (this: History, ...args) {
      // Outside the guard: an error of the browser itself belongs to the host.
      original.apply(this, args);
      later();
    };
  }
}
