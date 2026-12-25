import type { ResourceCenterFlow } from '@fnara/contracts';
import { createCorner } from './corner.js';
import { el } from './dom.js';
import { createNews } from './news.js';
import type { Player } from './players.js';
import type { Panel, PanelState } from './resource-panel.js';
import { sectionsOf } from './resource-sections.js';
import { createTexts } from './texts.js';

/** `{n}` is replaced. */
const WORDS = { en: { unread: '{n} new' }, ar: { unread: 'الجديد: {n}' }, fr: { unread: 'Nouveautés : {n}' } };
/** More than this is only "many". */
const MAX_COUNT = 9;

const CSS = `
.badge{min-width:20px;padding:0 6px;border-radius:10px;font-size:13px;line-height:20px;text-align:center;color:var(--fnara-color-accent);background:var(--on-accent)}
.badge[hidden]{display:none}
.launcher[aria-busy=true]{opacity:.8}
.corner.is-open{z-index:1}
/* A guide that wants the person for itself lies over the panel. */
.layer:has(~.layer .solo) .corner{z-index:auto}
`;

/** Where the person was in the panel before the address changed. */
let lastState: PanelState | undefined;

/** Only the button. The panel is a file of its own, because most people never open it. */
export const playResourceCenter: Player<ResourceCenterFlow> = (flow, context) => {
  const sections = sectionsOf(context.release, flow);
  if (!sections.length) return undefined;
  const { label, corner } = flow.content.button;
  const texts = createTexts(context.release, flow, WORDS);
  const place = createCorner({ flow, context, language: texts.language, corner, css: CSS, isFirst: true, settled: () => panel?.settle() });
  const { box, launcher, safe, signal } = place;
  let panel: Panel | undefined;
  let isLoading = false;

  const news = createNews(context);
  const badge = el('span', 'badge');
  badge.setAttribute('aria-hidden', 'true');
  /** The same in words, for a screen reader. */
  const spoken = el('span', 'status');
  launcher.append(texts.write(el('span', 'name'), 'button.label', label), badge, spoken);

  function count(): void {
    const n = sections.some(({ type }) => type === 'updates') ? news.count() : 0;
    badge.hidden = !n;
    badge.textContent = n > MAX_COUNT ? `${MAX_COUNT}+` : `${n}`;
    spoken.textContent = n ? texts.words.unread.replace('{n}', `${n}`) : '';
  }

  function newsSeen(): void {
    news.see();
    count();
  }

  count();
  launcher.setAttribute('aria-haspopup', 'dialog');

  const close = safe((takesFocus: boolean) => {
    if (!panel?.isOpen()) return;
    panel.close();
    box.classList.remove('is-open');
    launcher.setAttribute('aria-expanded', 'false');
    if (takesFocus) launcher.focus({ preventScroll: true });
  });

  async function open(takesFocus: boolean, state?: PanelState): Promise<void> {
    if (isLoading || panel?.isOpen()) return;
    if (!panel) {
      isLoading = true;
      launcher.setAttribute('aria-busy', 'true');
      // A failed file is loaded again with the next press.
      const create = await context.loadPanel().catch(() => undefined);
      isLoading = false;
      launcher.removeAttribute('aria-busy');
      if (!create || signal.aborted) return;
      safe(() => {
        panel = create({ flow, context, safe, close, news, newsSeen, state });
        box.append(panel.element);
        launcher.setAttribute('aria-controls', panel.element.id);
      })();
    }
    safe(() => {
      box.classList.add('is-open');
      launcher.setAttribute('aria-expanded', 'true');
      panel!.open(takesFocus);
      place.settle();
      // Still open after the address changed: not one more time.
      if (!state) context.emit({ type: 'guide_shown' });
    })();
  }

  launcher.onclick = () => void (panel?.isOpen() ? close(true) : open(true));

  const isPlaying = place.show((isBack) => {
    if (context.asked) void open(true);
    else if (isBack) void open(false, lastState);
  });
  if (!isPlaying) return undefined;

  return {
    stop: place.remove,
    onItems: safe(() => panel?.update()),
    onAsked: () => void open(true),
    onRoute: () => {
      lastState = panel?.state();
      // On a phone the panel hides the new page.
      place.leavePage(!!panel?.isOpen() && !panel.isModal());
    },
  };
};
