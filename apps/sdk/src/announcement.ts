import type { AnnouncementContent, AnnouncementFlow, ButtonAction } from '@fnara/contracts';
import { addStyles, BANNER_ROOT_ID, ensureShadowRoot } from '@fnara/ui-primitives';
import { openPage, renderBlocks } from './blocks.js';
import { button, el } from './dom.js';
import { createReader } from './language.js';
import { createLayer, isTaken, mountLayer, removeLayer } from './layer.js';
import type { Player } from './players.js';
import { createPush } from './push.js';

type Banner = Extract<AnnouncementContent, { format: 'banner' }>;

const WIDTHS = { small: 380, medium: 460, large: 640 } as const;
/** How often it looks at the clock, and whether the site left it on the page. */
const LOOK_EVERY_MS = 300;
/** A screen reader says only what changes after it was there. */
const SAY_AFTER_MS = 100;
/** A site that takes it away this often does not want it. */
const MAX_RETURNS = 10;

/** Background, text. Each pair has a contrast of 4.5 or more. */
const COLORS = {
  info: ['#1d4ed8', '#ffffff'],
  success: ['#166534', '#ffffff'],
  warning: ['#fcd34d', '#1e1a35'],
  danger: ['#b91c1c', '#ffffff'],
} as const;

const CSS = `
.card.modal{inset:0;margin:auto;height:fit-content}
.modal .body{max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px)}
[dir=rtl] .modal :is(h2,p)[dir=ltr]:first-child{padding:0 0 0 28px}
[dir=ltr] .modal :is(h2,p)[dir=rtl]:first-child{padding:0 28px 0 0}
`;
/** Below the other guides: the dark page of a tour covers it too. */
const BANNER_CSS = `
:host{z-index:calc(var(--fnara-z) - 1)!important}
.banner{position:fixed;left:0;right:0;color:var(--fnara-color-fg);background:var(--fnara-color-bg)}
.top{top:0;padding-top:env(safe-area-inset-top)}
.bottom{bottom:0;padding-bottom:env(safe-area-inset-bottom)}
.over{box-shadow:0 0 12px rgba(30,20,70,.3)}
.banner .body{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 16px;max-height:50vh;padding:8px 52px}
.banner .body>*{width:auto;margin:0;padding:0;opacity:1}
.banner img{max-height:48px}
.banner .video{width:240px}
.banner hr{display:none}
.banner .button{min-height:32px;padding-block:2px}
.banner .close{top:calc(50% - 16px)}
.banner.top .close{top:calc(50% - 16px + env(safe-area-inset-top)/2)}
`;

/** One in the center, and one at each edge. This makes room for another. */
const onPage = new Map<string, () => void>();

export const playAnnouncement: Player<AnnouncementFlow> = (flow, context) => {
  const { content } = flow;
  const isBanner = content.format === 'banner';
  const place = isBanner ? content.position : 'center';
  if (!context.asked && (onPage.has(place) || (!isBanner && isTaken()))) return undefined;
  onPage.get(place)?.();

  const { release } = context;
  const reader = createReader(release);
  const layer = createLayer(release.theme, reader.language);
  const life = new AbortController();
  const { signal } = life;
  const root = () => (isBanner ? ensureShadowRoot(BANNER_ROOT_ID) : context.root());
  const push = isBanner && content.mode === 'push' ? createPush(content.position) : undefined;
  const endsAt = Date.parse(flow.targeting.endsAt ?? '');
  /** Asked for after its end date: then the date says nothing any more. */
  const hasEnd = endsAt > Date.now();
  const focusBefore = document.activeElement as HTMLElement | null;
  let returns = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let resizes: ResizeObserver | undefined;

  function remove(): void {
    if (signal.aborted) return;
    life.abort();
    clearInterval(timer);
    resizes?.disconnect();
    push?.remove();
    const hadFocus = !!(layer.getRootNode() as Partial<ShadowRoot>).activeElement;
    removeLayer(layer);
    if (onPage.get(place) === replace) onPage.delete(place);
    // Unless the person already went on to something else.
    if ((hadFocus || !isBanner) && document.activeElement === document.body) focusBefore?.focus?.({ preventScroll: true });
  }

  /** Without a type it is over, but the person did not close it. */
  function end(type?: 'guide_completed' | 'guide_dismissed'): void {
    if (signal.aborted) return;
    remove();
    if (type) context.emit({ type });
    context.ended();
  }
  const dismiss = () => end('guide_dismissed');
  const replace = dismiss;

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

  function act(action: ButtonAction): void {
    if (action.type === 'next') return;
    if (action.type === 'done') return end('guide_completed');
    if (action.type === 'open_page') {
      // A message is read by then, and would be in the way on the next page. A banner may stay.
      if (!isBanner) dismiss();
      return openPage(action);
    }
    dismiss();
    if (action.type === 'start_flow') context.startFlow(action.flowId);
  }

  const parts = renderBlocks(content.blocks, `flows.${flow.id}.content.blocks`, reader, safe(act));
  const lines = parts.filter((part) => /^(H2|P)$/.test(part.tagName));
  const body = el('div', 'body');
  body.append(...parts);
  const box = isBanner ? makeBanner(content) : makeModal();
  if (content.dismissible) {
    const close = button('close', '', safe(dismiss));
    close.setAttribute('aria-label', reader.words.close);
    box.prepend(close);
  }
  layer.append(box);

  function makeBanner({ color, position, mode }: Banner): HTMLElement {
    const element = el('section', `banner ${position} ${mode}`);
    element.setAttribute('aria-label', lines[0]?.textContent || flow.id);
    // The buttons and the outline of the focus follow these too.
    const { style } = layer;
    const [background, text] = color === 'brand' ? [style.getPropertyValue('--fnara-color-accent'), style.getPropertyValue('--on-accent')] : COLORS[color];
    style.setProperty('--fnara-color-bg', background);
    style.setProperty('--fnara-color-fg', text);
    style.setProperty('--fnara-color-accent', text);
    style.setProperty('--on-accent', background);
    element.append(body);
    const status = el('div', 'status');
    status.setAttribute('role', color === 'danger' ? 'alert' : 'status');
    layer.append(status);
    setTimeout(() => (status.textContent = lines.map((line) => line.textContent).join('. ')), SAY_AFTER_MS);
    return element;
  }

  function makeModal(): HTMLDialogElement {
    const card = el('dialog', 'card modal');
    layer.classList.add('solo');
    card.tabIndex = -1;
    card.style.width = `${WIDTHS[(content as Extract<AnnouncementContent, { format: 'modal' }>).size]}px`;
    if (lines[0]) card.setAttribute('aria-label', lines[0].textContent!);
    lines.slice(1).forEach((line, i) => (line.id = `line-${i}`));
    card.setAttribute('aria-describedby', lines.slice(1).map((line) => line.id).join(' '));
    // The Escape key, or the back button of a phone.
    card.addEventListener('cancel', safe((event: Event) => {
      event.preventDefault();
      if (content.dismissible) dismiss();
    }));
    // A browser may close it all the same. One that must stay comes back.
    card.addEventListener('close', safe(() => (content.dismissible ? dismiss() : keep())));
    // Not for the site: many a menu or dialog closes on a click outside of it.
    for (const type of ['pointerdown', 'mousedown', 'click']) card.addEventListener(type, (event) => event.stopPropagation());
    card.append(body);
    return card;
  }

  function mount(): void {
    const into = root();
    mountLayer(into, layer);
    addStyles(into, isBanner ? BANNER_CSS : CSS);
  }

  const isOpen = () => layer.isConnected && (isBanner || !(box as HTMLDialogElement).showModal || box.matches(':is(dialog:modal)'));

  function show(): void {
    if (!layer.isConnected) mount();
    if (!isBanner) {
      const card = box as HTMLDialogElement;
      card.removeAttribute('open');
      // The browser keeps the focus and the clicks in there.
      if (card.showModal) card.showModal();
      else {
        card.before(el('div', 'dim'));
        card.setAttribute('open', '');
      }
      card.focus({ preventScroll: true });
    }
    measure();
  }

  /** The site took it away, for example because it replaced the whole page. */
  function keep(): void {
    if (isOpen()) return;
    if (++returns > MAX_RETURNS) return end();
    show();
  }

  const measure = safe(() => {
    // A long text scrolls, and the keyboard has to get there too.
    body.tabIndex = body.scrollHeight > body.clientHeight ? 0 : -1;
    push?.set(Math.ceil(box.getBoundingClientRect().height));
  });

  onPage.set(place, replace);
  safe(() => {
    show();
    if (globalThis.ResizeObserver) {
      resizes = new ResizeObserver(measure);
      resizes.observe(box);
    }
    timer = setInterval(safe(() => {
      if (hasEnd && Date.now() >= endsAt) return end();
      // Someone asked for a tour meanwhile.
      if (!isBanner && layer.isConnected && [...root().querySelectorAll('.solo')].pop() !== layer) return dismiss();
      keep();
    }), LOOK_EVERY_MS);
    context.emit({ type: 'guide_shown' });
  })();
  if (signal.aborted) return undefined;

  return {
    stop: remove,
    onRoute: safe(() => {
      // The rules decide about the new page too. The core asks them right after this, and starts the guide again.
      if (flow.targeting.trigger.type === 'page_load' && !context.asked) end();
    }),
  };
};
