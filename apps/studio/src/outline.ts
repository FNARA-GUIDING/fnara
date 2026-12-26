/**
 * The frame around the outlined element, and the covers that keep a click out of what the page's events do not guard:
 * frames, and the controls that the browser draws on a video or audio.
 */
import { isOwnHost, read, rootOf } from '@fnara/ui-primitives';

export const OUTLINE_CSS = `
.outline,.shield{position:fixed;pointer-events:none}
.outline{border:2px solid var(--fnara-color-accent);border-radius:3px;box-shadow:0 0 0 2px #fff}
.tag{position:fixed;max-width:calc(100vw - 8px);overflow:hidden;white-space:nowrap;text-overflow:ellipsis;pointer-events:none;padding:2px 8px;font:12px/18px system-ui,sans-serif;font-weight:600;color:#fff;background:var(--fnara-color-accent);border-radius:4px}
.shield{pointer-events:auto;cursor:crosshair}
@media (forced-colors:active){.outline{border-color:Highlight}}
`;

const px = (value: number) => `${value}px`;

function cover(box: HTMLElement, { left, top, width, height }: DOMRect): void {
  Object.assign(box.style, { left: px(left), top: px(top), width: px(width), height: px(height) });
}

const UNGUARDED = 'iframe,frame,video[controls],audio[controls]';
/** How often the page is searched for them: walking a large page costs. */
const SEARCH_MS = 1000;

/** Also in open shadow roots. */
function unguardedIn(root: Document | ShadowRoot): Element[] {
  return [...root.querySelectorAll('*')].flatMap((element) => {
    if (isOwnHost(element)) return [];
    const inner = read(element, 'shadowRoot');
    if (inner) return unguardedIn(inner);
    return Element.prototype.matches.call(element, UNGUARDED) ? [element] : [];
  });
}

/** Where a click would reach it. An element that is see-through still takes clicks, so it stays. */
function takesClicks(element: Element): DOMRect[] {
  const rect = Element.prototype.getBoundingClientRect.call(element);
  const hidden =
    Element.prototype.checkVisibility?.call(element, { visibilityProperty: true }) === false || getComputedStyle(element).pointerEvents === 'none';
  return rect.width && rect.height && !hidden ? [rect] : [];
}

/** What is really at a point of the window, under our own elements and also in open shadow roots. */
export function hitTest(x: number, y: number): Element | undefined {
  let hit = document.elementsFromPoint(x, y).find((element) => !isOwnHost(element));
  for (let inner = hit; inner && read(inner, 'shadowRoot'); ) {
    const shadow = read(inner, 'shadowRoot')!;
    inner = shadow.elementsFromPoint(x, y).find((element) => element !== hit && rootOf(element) === shadow);
    if (inner) hit = inner;
  }
  return hit;
}

export function createOutline(root: ShadowRoot, { onPoint, onChoose }: { onPoint(target: Element): void; onChoose(target: Element): void }) {
  const box = document.createElement('div');
  box.className = 'outline';
  const tag = document.createElement('div');
  tag.className = 'tag';
  tag.dir = 'auto';
  box.hidden = tag.hidden = true;
  root.append(box, tag);
  const shields: HTMLElement[] = [];
  let unguarded: Element[] = [];
  let searched = 0;

  function shield(): HTMLElement {
    const element = document.createElement('div');
    element.className = 'shield';
    const under = (run: (target: Element) => void) => (event: MouseEvent) => {
      const target = hitTest(event.clientX, event.clientY);
      if (target) run(target);
    };
    element.onpointermove = under(onPoint);
    element.onclick = under(onChoose);
    root.append(element);
    return element;
  }

  return {
    /** The outline of `element`, with its name. Nothing for none, or for one that takes no space any more. */
    show(element: Element | undefined, words: string): void {
      const rect = element && read(element, 'isConnected') ? Element.prototype.getBoundingClientRect.call(element) : undefined;
      box.hidden = tag.hidden = !rect || (!rect.width && !rect.height);
      if (box.hidden) return;
      cover(box, rect!);
      if (tag.textContent !== words) tag.textContent = words;
      // Above the element, or below it at the top of the window: not over what it names.
      tag.style.left = px(Math.max(4, Math.min(rect!.left, innerWidth - tag.offsetWidth - 4)));
      const above = rect!.top - 24;
      tag.style.top = px(above >= 2 ? above : Math.min(rect!.bottom + 4, innerHeight - 24));
    },
    /** A click in a frame goes to the frame's own page, so while picking each one gets a cover. */
    shields(on: boolean): void {
      if (!on) searched = 0;
      else if (Date.now() - searched >= SEARCH_MS) {
        searched = Date.now();
        unguarded = unguardedIn(document);
      }
      const rects = on ? unguarded.filter((element) => read(element, 'isConnected')).flatMap(takesClicks) : [];
      while (shields.length > rects.length) shields.pop()!.remove();
      rects.forEach((rect, i) => cover((shields[i] ??= shield()), rect));
    },
  };
}
