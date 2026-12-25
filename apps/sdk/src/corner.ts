import type { Corner, Flow, Language } from '@fnara/contracts';
import { addStyles, BANNER_ROOT_ID } from '@fnara/ui-primitives';
import { button, el } from './dom.js';
import { createLayer, mountLayer, removeLayer } from './layer.js';
import type { PlayerContext } from './players.js';

/** To the edges of the window, and between two buttons in the same corner. */
const GAP = 16;
/** How often it looks what else is in its corner, and whether the site left it on the page. */
const LOOK_EVERY_MS = 300;
/** A site that takes it away this often does not want it. */
const MAX_RETURNS = 10;
/** After a new address, the rules may start the same flow again at once. Then it is open if it was. */
const REOPEN_MS = 2000;

const CSS = `
.corner{position:fixed;display:flex;flex-direction:column-reverse;gap:10px;pointer-events:none;max-width:calc(100vw - 32px)}
.corner>*{pointer-events:auto}
.corner{align-items:flex-start}
/* Margins, because align-items turns around with the reading direction and the corner does not. */
.bottom-right{right:16px}
.corner.bottom-right>*{margin-left:auto}
.bottom-left{left:16px}
.corner.bottom-left>*{margin-right:auto}
.launcher{display:flex;align-items:center;gap:10px;max-width:100%;min-height:44px;padding:8px 16px;font-weight:600;border-radius:22px;color:var(--on-accent);background:var(--fnara-color-accent);box-shadow:0 0 0 1px rgba(30,20,70,.12),0 6px 18px rgba(30,20,70,.24)}
.launcher .name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.launcher:focus-visible{outline:2px solid var(--fnara-color-fg);outline-offset:2px;box-shadow:0 0 0 2px var(--fnara-color-bg)}
.corner>.card{position:relative;inset:auto;max-width:100%}
.card[hidden]{display:none}
.bar{height:6px;border-radius:3px;background:rgba(30,26,53,.16);overflow:hidden}
.bar i{display:block;height:100%;border-radius:inherit;background:var(--fnara-color-accent)}
ul{display:grid;gap:4px;margin:0;padding:0;list-style:none}
.item{display:flex;gap:12px;width:100%;padding:8px;text-align:start;border-radius:8px}
:is(button,a).item:hover{background:rgba(30,26,53,.07)}
.item>span{min-width:0;overflow-wrap:anywhere}
.item small{display:block;font-size:13px;line-height:18px;font-weight:400;opacity:.86}
.item b{display:block;font-weight:600}
`;

let reopen: { id: string; at: number } | undefined;

interface Options {
  flow: Flow;
  context: PlayerContext;
  language: Language;
  corner: Corner;
  /** Added after the shared styles, which it may change. */
  css: string;
  /** Has the corner itself. Whatever else is there goes above it. */
  isFirst?: boolean;
  /** Called when it was put in its place, and now and then. */
  settled?(): void;
}

/** A button in a bottom corner of the window, and what it opens. It stays on the page until the flow ends. */
export function createCorner({ flow, context, language, corner, css, isFirst, settled }: Options) {
  const layer = createLayer(context.release.theme, language);
  const life = new AbortController();
  const { signal } = life;
  const box = el('div', `corner ${corner}`);
  box.dataset.corner = corner;
  const launcher = button('launcher', '', () => {});
  launcher.setAttribute('aria-expanded', 'false');
  // The button is at the bottom: `column-reverse`, so that the Tab key goes from it into what it opens.
  box.append(launcher);
  layer.append(box);
  let returns = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let offset = -1;

  function remove(): void {
    if (signal.aborted) return;
    life.abort();
    clearInterval(timer);
    removeLayer(layer);
  }

  function end(): void {
    if (signal.aborted) return;
    remove();
    context.ended();
  }

  /** An error in here must not leave anything on the page. */
  const safe =
    <A extends unknown[]>(action: (...args: A) => void) =>
    (...args: A) => {
      if (signal.aborted) return;
      try {
        action(...args);
      } catch {
        end();
      }
    };

  // Not for the site: many a menu or dialog closes on a click outside of it, and a key may be a shortcut there.
  for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'keypress', 'keyup']) box.addEventListener(type, (event) => event.stopPropagation());

  function mount(): void {
    const root = context.root();
    mountLayer(root, layer);
    if (isFirst) root.prepend(layer);
    addStyles(root, CSS);
    addStyles(root, css);
  }

  /** Above a banner at the bottom, and above another button that is before it in this corner. */
  const settle = safe(() => {
    const root = layer.getRootNode() as ShadowRoot;
    const banner = document.getElementById(BANNER_ROOT_ID)?.shadowRoot?.querySelector('.banner.bottom');
    let from = GAP + (banner?.getBoundingClientRect().height ?? 0);
    for (const other of root.querySelectorAll<HTMLElement>(`[data-corner="${corner}"]`)) {
      if (other === box) break;
      // Only the button counts. What it opens lies over this one.
      from = Math.max(from, innerHeight - other.querySelector('button')!.getBoundingClientRect().top + GAP / 2);
    }
    if (from !== offset) {
      offset = from;
      box.style.bottom = `${from}px`;
      box.style.setProperty('--from', `${from}px`);
    }
    settled?.();
  });

  const keep = safe(() => {
    if (!layer.isConnected) {
      if (++returns > MAX_RETURNS) return end();
      mount();
    }
    const { host } = layer.getRootNode() as ShadowRoot;
    // A tour that is over can leave it in a dialog of the site, which would take this with it.
    if (host.parentNode !== document.body && !host.shadowRoot!.querySelector('.solo')) {
      host.removeAttribute('popover');
      document.body.append(host);
    }
    settle();
  });

  return {
    layer,
    box,
    launcher,
    signal,
    safe,
    settle,
    remove,
    end,
    /** Puts it on the page. `open` runs once it is there. `isBack`: it was open before the address changed. False: it failed. */
    show(open: (isBack: boolean) => void): boolean {
      safe(() => {
        mount();
        const isBack = reopen?.id === flow.id && Date.now() - reopen.at < REOPEN_MS;
        reopen = undefined;
        open(isBack);
        settle();
        timer = setInterval(keep, LOOK_EVERY_MS);
        addEventListener('resize', settle, { signal });
      })();
      return !signal.aborted;
    },
    /** The rules decide about a new page too. The core asks them right after this, and starts the flow again. */
    leavePage(isOpen: boolean): void {
      if (flow.targeting.trigger.type !== 'page_load' || context.asked) return;
      if (isOpen) reopen = { id: flow.id, at: Date.now() };
      end();
    },
  };
}
