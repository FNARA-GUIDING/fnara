import type { ResourceCenterFlow } from '@fnara/contracts';
import { createCorner } from './corner.js';
import { el } from './dom.js';
import type { Player } from './players.js';
import type { Panel } from './resource-panel.js';
import { sectionsOf } from './resource-sections.js';
import { createTexts } from './texts.js';

const CSS = `
.launcher[aria-busy=true]{opacity:.8}
.corner.is-open{z-index:1}
/* A guide that wants the person for itself lies over the panel. */
.layer:has(~.layer .solo) .corner{z-index:auto}
`;

/** The tab that was open before the address changed. */
let lastTab: string | undefined;

/** Only the button. The panel is a file of its own, because most people never open it. */
export const playResourceCenter: Player<ResourceCenterFlow> = (flow, context) => {
  if (!sectionsOf(context.release, flow).length) return undefined;
  const { label, corner } = flow.content.button;
  const texts = createTexts(context.release, flow, { en: {} });
  const place = createCorner({ flow, context, language: texts.language, corner, css: CSS, isFirst: true, settled: () => panel?.settle() });
  const { box, launcher, safe, signal } = place;
  let panel: Panel | undefined;
  let isLoading = false;

  launcher.append(texts.write(el('span', 'name'), 'button.label', label));
  launcher.setAttribute('aria-haspopup', 'dialog');

  const close = safe((takesFocus: boolean) => {
    if (!panel?.isOpen()) return;
    panel.close();
    box.classList.remove('is-open');
    launcher.setAttribute('aria-expanded', 'false');
    if (takesFocus) launcher.focus({ preventScroll: true });
  });

  async function open(takesFocus: boolean, tab?: string): Promise<void> {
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
        panel = create({ flow, context, safe, close, tab });
        box.append(panel.element);
        launcher.setAttribute('aria-controls', panel.element.id);
      })();
    }
    safe(() => {
      box.classList.add('is-open');
      launcher.setAttribute('aria-expanded', 'true');
      panel!.open(takesFocus);
      place.settle();
      context.emit({ type: 'guide_shown' });
    })();
  }

  launcher.onclick = () => void (panel?.isOpen() ? close(true) : open(true));

  const isPlaying = place.show((isBack) => {
    if (context.asked) void open(true);
    else if (isBack) void open(false, lastTab);
  });
  if (!isPlaying) return undefined;

  return {
    stop: place.remove,
    onItems: safe(() => panel?.update()),
    onAsked: () => void open(true),
    onRoute: () => {
      lastTab = panel?.tab();
      // On a phone the panel hides the new page.
      place.leavePage(!!panel?.isOpen() && !panel.isModal());
    },
  };
};
