/** The small bar of the studio, in a shadow root of its own. */
import { addStyles, ensureShadowRoot } from '@fnara/ui-primitives';
import type { State } from './session.js';
import { MESSAGES, minutesLeft, purpose, timeLeft, warning, WARN_MINUTES } from './texts.js';

export const STUDIO_ROOT_ID = 'fnara-studio-root';
const FIRST_SAY_MS = 100;

/** `!important` on the host element: the styles of the page win over the ones in here, unless these are important. */
const CSS = `
:host{all:initial!important;position:fixed!important;inset:auto 0 0 0!important;z-index:var(--fnara-z)!important;pointer-events:none!important}
*{box-sizing:border-box}
[hidden]{display:none!important}
.bar{pointer-events:auto;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;max-width:640px;max-height:70vh;overflow:auto;margin:0 auto;margin-bottom:8px;width:calc(100% - 16px);padding:12px 14px;font:14px/20px system-ui,sans-serif;text-align:start;color:var(--fnara-color-fg);background:var(--fnara-color-bg);border:2px solid var(--fnara-color-accent);border-radius:var(--fnara-radius);box-shadow:0 8px 32px rgba(30,20,70,.28)}
.info{flex:1 1 220px;min-width:0}
.bar[dir=ltr] p{text-align:left}
.bar[dir=rtl] p{text-align:right}
p{margin:0;overflow-wrap:anywhere}
.label{font-size:12px;line-height:16px;font-weight:700;color:var(--fnara-color-accent)}
.name{font-weight:700}
.time{font-variant-numeric:tabular-nums}
.message{flex:1 1 100%;order:1}
.soon{font-weight:700;color:#8a3b00}
.tools:empty{display:none}
.actions{display:flex;flex-wrap:wrap;gap:8px;order:2;margin-inline-start:auto}
button{min-height:36px;padding:4px 14px;font:inherit;font-weight:600;color:var(--fnara-color-accent);background:var(--fnara-color-bg);border:1px solid currentColor;border-radius:8px;cursor:pointer}
button:hover{text-decoration:underline}
button:disabled{cursor:default;opacity:.6;text-decoration:none}
button:focus-visible,.bar:focus-visible{outline:2px solid var(--fnara-color-accent);outline-offset:2px}
.status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media (prefers-reduced-motion:no-preference){.bar{animation:in .18s ease-out}@keyframes in{from{opacity:0}}}
@media (forced-colors:active){.bar{border-color:CanvasText}}
`;

/** Never `innerHTML`: names stay plain text, and pages that demand trusted types keep working. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/**
 * A line of its own words, which have their own direction: our English reads left to right on every page. The line
 * itself keeps the side of the page.
 */
function line(className: string, direction: 'ltr' | 'auto' = 'ltr') {
  const element = el('p', className);
  const text = el('span', '');
  text.dir = direction;
  element.append(text);
  return { element, text };
}

function button(label: string, onClick: () => unknown): HTMLButtonElement {
  const element = el('button', '', label);
  element.type = 'button';
  element.dir = 'ltr';
  element.onclick = () => void onClick();
  return element;
}

export function createBar({ onRetry, onClose }: { onRetry(): unknown; onClose(): unknown }) {
  const bar = el('section', 'bar');
  bar.setAttribute('aria-label', 'Fnara studio');
  bar.lang = 'en';
  // Takes the focus when the button that had it goes away.
  bar.tabIndex = -1;
  // The page's reading direction places the parts. Each text has the direction of its own words.
  bar.dir = getComputedStyle(document.body).direction;

  const info = el('div', 'info');
  const label = line('label');
  label.text.textContent = 'Fnara studio';
  const name = line('name', 'auto');
  const what = line('what');
  const time = line('time');
  info.append(label.element, name.element, what.element, time.element);
  const message = line('message');
  /** The picker of part 3 goes in here. */
  const tools = el('div', 'tools');
  const actions = el('div', 'actions');
  const retry = button('Try again', onRetry);
  const close = button('Close studio', onClose);
  actions.append(retry, close);
  // Says changes to screen readers. Not the time, which would be read every minute.
  const status = el('p', 'status');
  status.setAttribute('role', 'status');
  status.dir = 'ltr';
  bar.append(info, message.element, tools, actions, status);

  const root = ensureShadowRoot(STUDIO_ROOT_ID);
  addStyles(root, CSS);
  root.append(bar);
  const { host } = root;

  /** What was last said, so that the same is not said again every second or minute. */
  let said = '';
  let latest = '';
  let listening = false;
  // A screen reader hears only changes of a live region it already knows, so the first text comes a moment later.
  setTimeout(() => {
    listening = true;
    status.textContent = latest;
  }, FIRST_SAY_MS);
  const say = (key: string, text: string) => {
    if (key === said) return;
    said = key;
    latest = text;
    if (listening) status.textContent = text;
  };

  return {
    /** A website that renders its `body` anew takes the bar with it. */
    restore(): void {
      if (!host.isConnected) document.body.append(host);
    },
    remove(): void {
      host.remove();
    },
    show(state: State): void {
      const focused = root.activeElement;
      const active = state.name === 'active' ? state : undefined;
      name.element.hidden = what.element.hidden = time.element.hidden = !active;
      retry.hidden = state.name !== 'unreachable' && state.name !== 'not_ended';
      close.textContent = active ? 'End session' : state.name === 'ending' ? 'Ending…' : state.name === 'left' || state.name === 'left_older' ? 'Close' : 'Close studio';
      close.disabled = state.name === 'ending';
      let text = '';
      let soon = false;
      if (active) {
        const minutes = minutesLeft(active.endsAt);
        name.text.textContent = active.studio.guide.name;
        what.text.textContent = purpose(active.studio);
        time.text.textContent = timeLeft(minutes);
        soon = minutes <= WARN_MINUTES;
        if (soon) text = warning(minutes);
        const opened = `Studio open for ${name.text.textContent}. ${what.text.textContent}. ${time.text.textContent}.`;
        say(soon ? 'soon' : 'active', soon ? text : opened);
      } else {
        text = MESSAGES[state.name as keyof typeof MESSAGES];
        say(state.name, text);
      }
      message.text.textContent = text;
      message.element.hidden = !text;
      message.element.classList.toggle('soon', soon);
      time.element.classList.toggle('soon', soon);
      if (focused instanceof HTMLButtonElement && (focused.hidden || focused.disabled)) bar.focus();
    },
  };
}
