/**
 * Picking an element on the page. While picking, the page hears nothing: no pointer, click, submit or key reaches it,
 * and also no "the mouse left", so a menu that opened on hover stays open. A press on the bar never reaches the page.
 */
import type { ElementTarget, StudioElement } from '@fnara/contracts';
import { describeElement, findElement, read } from '@fnara/ui-primitives';
import type { Bar } from './bar.js';
import { createOutline } from './outline.js';
import type { SaveResult } from './session.js';
import { describeInWords, gradeText, identity, PICK, SAVE_MESSAGES, textWarning } from './texts.js';
import { createTools, type Action, type Mode } from './tools.js';
import { isGone, isShown, kids, pointed, sibling, up } from './tree.js';

/** Also follows the outlined element while the page moves by itself. */
const FOLLOW_MS = 100;
/** The least time between two searches for an element equal to the chosen one: searching a large page costs. */
const AGAIN_MS = 500;

/** Stopped before the page hears them. */
const EVENTS = [
  'pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave',
  'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'click', 'dblclick', 'auxclick',
  'contextmenu', 'dragstart', 'selectstart', 'submit', 'touchstart', 'touchmove', 'touchend', 'touchcancel',
];
/** What can still come of a press after it began. */
const PRESS_ENDS = new Set([
  'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchend', 'touchcancel',
]);
/** Also kept from their own effect. Not the touch events: the page must still scroll, and a tap must still click. */
const PREVENTED = new Set(['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'dragstart', 'selectstart', 'submit']);

/** How long after a release a click of the same press can still come, such as after a tap. */
const CLICK_MS = 500;

/** A finger moves these as soon as it touches them, unless the touch itself is prevented. Then there is no click. */
const MOVES_BY_TOUCH = 'input[type=range]';

/** A press on our own elements ends here, before any listener of the site, and is handed on to our button or cover. */
function keepFromSite(event: Event): void {
  event.stopImmediatePropagation();
  // A press does not take the focus away from the page: a menu that closes without it stays open.
  if (event.type === 'mousedown') event.preventDefault();
  const [at] = event.composedPath();
  const own = (at as Element).closest?.('button,.shield') as unknown as Record<string, ((event: Event) => void) | null> | null;
  own?.[`on${event.type}`]?.(event);
}

const targetOf = (event: Event) => {
  const [target] = event.composedPath();
  return target instanceof Element ? target : (target as Node | undefined)?.parentElement;
};

/** Not a click or a menu that the keyboard made, which is no part of any press. */
const endsPress = (event: Event) =>
  PRESS_ENDS.has(event.type) &&
  !(event.type === 'click' && !(event as MouseEvent).detail) &&
  !(event.type === 'contextmenu' && (event as MouseEvent).button !== 2);

export function createPicker(bar: Bar, save: (element: StudioElement) => Promise<SaveResult>) {
  /** Only while the session is open. */
  let enabled = false;
  let mode: Mode = 'browse';
  let current: Element | undefined;
  /** `current` in words. Written when it changes, as reading a large element costs. */
  let words = '';
  /** `current` is no longer on the page. */
  let gone = false;
  /** What an element must share with the chosen one to take its place. */
  let chosen: string | undefined;
  /** When an equal element was last looked for. */
  let askedAt = 0;
  /** To step back down the way one came up. */
  let below: Element[] = [];
  let target: ElementTarget | undefined;
  let note = '';
  /** Where the mouse was last, for the key that starts picking without moving it. */
  let lastPointed: Element | null | undefined;
  /**
   * Who heard the press begin that is going on. That one hears it end, also when the picking starts or ends before it
   * does. None between presses: a click can come without a press, as from a screen reader.
   */
  let press: 'picker' | 'site' | undefined;
  let over: ReturnType<typeof setTimeout> | undefined;
  /** The keys that were stopped and are still held, by `code`. */
  const down = new Set<string>();

  const holdsPage = () => enabled && (mode === 'pick' || mode === 'chosen' || mode === 'saving');
  function look(element: Element | undefined): void {
    current = element;
    words = element ? describeInWords(element) : '';
    gone = false;
    askedAt = 0;
  }
  /** On the bar or a cover: by the bar itself, not by an id that the website can have too. */
  const fromBar = (event: Event) => event.composedPath().includes(bar.root.host);
  /** What one cannot pick inside of. */
  const limit = () => {
    if (!current) return '';
    const name = read(current, 'localName');
    if (name === 'iframe' || name === 'frame') return PICK.frame;
    const hidesParts = name.includes('-') && !read(current, 'shadowRoot') && !read(current, 'children').length;
    return hidesParts ? PICK.closed : '';
  };

  const outline = createOutline(bar.root, { onPoint: point, onChoose: choose });
  const tools = createTools(bar.root, bar.tools, act);

  function follow(): void {
    if (holdsPage() && current && (gone || isGone(current))) {
      // A page that renders a part anew puts an equal element in its place, at once or a moment later. A page can do so
      // again and again, so it is looked for at most twice a second.
      if (target && !read(current, 'isConnected')) {
        if (Date.now() - askedAt >= AGAIN_MS) replace();
        // Too early to look: nothing is said, and the outline stays where it was.
        else if (!gone) return outline.shields(true);
      }
      const left = isGone(current);
      if (left !== gone) {
        gone = left;
        render();
        if (gone) bar.announce(mode === 'pick' ? PICK.gone : PICK.chosenGone);
        return;
      }
    }
    outline.show(holdsPage() ? current : undefined, words);
    outline.shields(holdsPage());
  }

  /** Puts what the finder finds for the choice in its place, if it is equal to what was chosen. */
  function replace(): void {
    askedAt = Date.now();
    const found = findElement(target!).element;
    if (found && !isGone(found) && chosen && identity(found) === chosen) current = found;
  }

  function render(): void {
    bar.tools.hidden = !enabled;
    bar.compact(enabled && mode !== 'browse');
    if (enabled) {
      const about = gone ? (mode === 'pick' ? PICK.gone : PICK.chosenGone) : limit();
      tools.show({
        mode,
        element: words,
        grade: target ? gradeText(target) : '',
        canSave: !!target && target.grade !== 'missing',
        textWarning: target ? textWarning(target) : '',
        note: note || (mode === 'pick' || mode === 'chosen' ? about : ''),
        barIsUp: bar.isUp(),
      });
    }
    follow();
  }

  function point(hit: Element): void {
    const meant = mode === 'pick' && pointed(hit);
    if (!meant || meant.element === current) return;
    below = meant.below;
    look(meant.element);
    render();
  }

  /** Writes the selectors of the outlined element, and says what was chosen. */
  function take(): void {
    if (!current || isGone(current)) return;
    target = describeElement(current);
    chosen = identity(current);
    mode = 'chosen';
    note = '';
    render();
    bar.announce([PICK.chosen(words), gradeText(target), limit(), textWarning(target)].join(' '));
  }

  function choose(hit: Element): void {
    const meant = (mode === 'pick' || mode === 'chosen') && pointed(hit);
    if (!meant) return;
    below = meant.below;
    look(meant.element);
    take();
  }

  /** The element to start from: under the mouse, else the one with the focus, else the first one. */
  function first(): Element | undefined {
    const known = [lastPointed, document.activeElement].find((element) => element && read(element, 'isConnected') && isShown(element) && pointed(element));
    if (!known) return kids(document.body)[0];
    const meant = pointed(known)!;
    below = meant.below;
    return meant.element;
  }

  function begin(): void {
    // The answer to a save still has to say what became of this pick.
    if (mode === 'saving') return;
    below = [];
    // Looked for first: should that fail, the page is not left held with nothing to pick.
    look(first());
    mode = 'pick';
    target = undefined;
    note = '';
    render();
    bar.announce(`${PICK.pick} ${words}`);
  }

  function cancel(): void {
    mode = 'browse';
    target = undefined;
    look(undefined);
    note = '';
    render();
    bar.announce(PICK.browse);
  }

  function go(to: 'previous' | 'next' | 'parent' | 'child'): void {
    if (mode !== 'pick' && mode !== 'chosen') return;
    // A key or a button is rare, so an element that left the page is looked for at once.
    if (target && current && !read(current, 'isConnected')) replace();
    let found: Element | undefined;
    if (!current || isGone(current)) {
      // A choice is not given up for another element without a word.
      if (mode === 'chosen') {
        gone = true;
        render();
        return bar.announce(PICK.chosenGone);
      }
      found = first();
    } else if (to === 'parent') {
      found = up(current);
      if (found) below.push(current);
    } else if (to === 'child') {
      const back = below.pop();
      found = back && read(back, 'isConnected') ? back : kids(current)[0];
    } else {
      found = sibling(current, to === 'next' ? 1 : -1);
      if (found) below = [];
    }
    if (!found) {
      return bar.announce({ previous: PICK.noPrevious, next: PICK.noNext, parent: PICK.noParent, child: PICK.noChild }[to]);
    }
    look(found);
    Element.prototype.scrollIntoView.call(found, { block: 'nearest', inline: 'nearest', behavior: 'instant' });
    bar.avoid(Element.prototype.getBoundingClientRect.call(found));
    if (mode === 'chosen') return take();
    render();
    bar.announce(`${words} ${limit()}`);
  }

  async function keepPick(): Promise<void> {
    if (mode !== 'chosen' || !target || target.grade === 'missing') return;
    const { selectors, grade } = target;
    mode = 'saving';
    note = '';
    render();
    let result: SaveResult;
    try {
      result = await save({ selectors, grade });
    } catch {
      // Something unforeseen: the bar must not say “Saving…” for ever.
      result = 'unreachable';
    }
    // The session is over, and the bar says so.
    if (result === 'over') return;
    mode = result === 'saved' ? 'saved' : 'chosen';
    note = result === 'saved' ? PICK.saved : SAVE_MESSAGES[result];
    render();
    bar.announce(note);
  }

  function act(action: Action): void {
    if (action === 'pick') begin();
    else if (action === 'choose') take();
    else if (action === 'cancel') cancel();
    else if (action === 'save') void keepPick();
    else if (action === 'moveBar') {
      bar.move();
      render();
    } else go(action);
  }

  function onPage(event: Event): void {
    if (!event.isTrusted) return;
    const ours = fromBar(event);
    if (event.type === 'pointerdown') {
      clearTimeout(over);
      press = holdsPage() ? 'picker' : ours ? undefined : 'site';
    } else if (press && event.type !== 'mousedown' && endsPress(event)) {
      // Not at once: what else comes of this press, a `dblclick` or a menu, comes right after its click.
      clearTimeout(over);
      over = setTimeout(() => (press = undefined), event.type === 'click' ? 0 : CLICK_MS);
    }
    if (ours) return keepFromSite(event);
    // The site heard this press begin, before the picking did: its end is the site's, and chooses nothing.
    if (holdsPage() && press === 'site' && endsPress(event)) return;
    if (!holdsPage()) {
      if (press === 'picker' && endsPress(event)) {
        event.stopImmediatePropagation();
        if (PREVENTED.has(event.type) && event.cancelable) event.preventDefault();
      } else if (enabled && event.type === 'pointermove') lastPointed = targetOf(event);
      return;
    }
    event.stopImmediatePropagation();
    const hit = targetOf(event);
    const is = (css: string) => !!hit && Element.prototype.matches.call(hit, css);
    const held = event.type === 'touchstart' && is(MOVES_BY_TOUCH);
    if ((PREVENTED.has(event.type) || held) && event.cancelable) event.preventDefault();
    if (!hit) return;
    // Only a pointer that moves outlines. A `pointerover` also comes when the page scrolls or changes under a resting
    // one, and would take the outline away from where the keys put it.
    if (event.type === 'pointermove') point(hit);
    else if (event.type === 'click') choose(hit);
    // A disabled button or field gets no click, and neither does what was held by its touch.
    else if (event.type === 'pointerup' && (Element.prototype.closest.call(hit, ':disabled') || ((event as PointerEvent).pointerType === 'touch' && is(MOVES_BY_TOUCH)))) {
      choose(hit);
    }
  }

  /** What a key does while picking. Left and right swap on a right-to-left page, like the branches of a tree. */
  function actionOf(key: string): Action | undefined {
    const [out, into] = bar.isRtl() ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight'];
    if (key === 'Escape') return mode === 'saving' ? undefined : 'cancel';
    if (key === 'ArrowUp') return 'previous';
    if (key === 'ArrowDown') return 'next';
    if (key === out) return 'parent';
    if (key === into) return 'child';
    if (key === 'Enter' || key === ' ') return mode === 'pick' ? 'choose' : 'save';
    return undefined;
  }

  function onKey(event: KeyboardEvent): void {
    if (!event.isTrusted) return;
    const ours = fromBar(event);
    const { key, type, code } = event;
    // The keys of the bar are not for the site either. Its buttons still work: that is not stopped by this.
    if (ours) event.stopImmediatePropagation();
    // A new press: the release of the one before was not heard, for example in another window.
    if (type === 'keydown' && !event.repeat) down.delete(code);
    // A key that was stopped stays stopped until it is released, also when what it did ended the picking or the studio.
    if (down.has(code)) {
      if (type === 'keyup') down.delete(code);
      // On the bar, the release of Space and the `keypress` of Enter press the button.
      if (type === 'keydown' || (type === 'keyup' && !ours)) event.preventDefault();
      return event.stopImmediatePropagation();
    }
    if (ours && type === 'keydown' && (key === 'Enter' || key === ' ')) down.add(code);
    // A release that is not of a stopped key: the site heard the key go down, a modifier for example.
    if (!enabled || (type === 'keyup' && !ours)) return;
    const starts = event.altKey && event.shiftKey && event.code === 'KeyP';
    if (!holdsPage()) {
      if (!starts) return;
    } else if (!starts && (key === 'Tab' || event.ctrlKey || event.metaKey || event.altKey || /^F\d/.test(key))) {
      // Tab leads to the bar, and the shortcuts of the browser stay.
      return;
    }
    const action = starts ? undefined : actionOf(key);
    // On a button of the bar, Enter and Space press it. In the published words, the arrows scroll.
    const scrolls = key.startsWith('Arrow') && (event.composedPath()[0] as Element).classList.contains('personal');
    if (ours && !starts && (!action || key === 'Enter' || key === ' ' || scrolls)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (type !== 'keydown' || event.repeat) return;
    down.add(code);
    if (starts) begin();
    else if (action) act(action);
  }

  const stopped = new AbortController();
  const listening = { capture: true, passive: false, signal: stopped.signal };
  // These stay after `stop`, when they only see out the keys and the press that are still held.
  const forGood = { capture: true, passive: false };
  for (const type of EVENTS) addEventListener(type, onPage, forGood);
  for (const type of ['keydown', 'keypress', 'keyup']) addEventListener(type, onKey as EventListener, forGood);
  addEventListener('scroll', follow, listening);
  addEventListener('resize', follow, listening);
  const following = setInterval(follow, FOLLOW_MS);
  render();

  return {
    /** Off: the page works as usual and the buttons of picking are gone. A pick is kept for when it is on again. */
    enable(on: boolean): void {
      if (on === enabled) return;
      enabled = on;
      render();
    },
    stop(): void {
      enabled = false;
      render();
      clearInterval(following);
      stopped.abort();
    },
  };
}
