/**
 * Picking an element on the page. While picking, the page hears nothing: no pointer, click, submit or key reaches it,
 * and also no "the mouse left", so a menu that opened on hover stays open.
 */
import type { ElementTarget, StudioElement } from '@fnara/contracts';
import { describeElement } from '@fnara/ui-primitives';
import type { Bar } from './bar.js';
import { createOutline } from './outline.js';
import type { SaveResult } from './session.js';
import { describeInWords, gradeText, PICK, SAVE_MESSAGES } from './texts.js';
import { createTools, type Action, type Mode } from './tools.js';
import { isOurs, isShown, kids, pointed, sibling, up } from './tree.js';

/** Also follows the outlined element while the page moves by itself. */
const FOLLOW_MS = 100;

/** Stopped before the page hears them. */
const EVENTS = [
  'pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave',
  'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'click', 'dblclick', 'auxclick',
  'contextmenu', 'dragstart', 'selectstart', 'submit', 'touchstart', 'touchmove', 'touchend',
];
/** Also kept from their own effect. Not the touch events: the page must still scroll, and a tap must still click. */
const PREVENTED = new Set(['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'dragstart', 'selectstart', 'submit']);

const fromOurs = (event: Event) => event.composedPath().some((node) => node instanceof Element && isOurs(node));
const targetOf = (event: Event) => {
  const [target] = event.composedPath();
  return target instanceof Element ? target : (target as Node | undefined)?.parentElement;
};

export function createPicker(bar: Bar, save: (element: StudioElement) => Promise<SaveResult>) {
  /** Only while the session is open. */
  let enabled = false;
  let mode: Mode = 'browse';
  let current: Element | undefined;
  /** To step back down the way one came up. */
  let below: Element[] = [];
  let target: ElementTarget | undefined;
  let note = '';
  /** Where the mouse was last, for the key that starts picking without moving it. */
  let lastPointed: Element | null | undefined;

  const holdsPage = () => enabled && (mode === 'pick' || mode === 'chosen' || mode === 'saving');
  const words = () => (current ? describeInWords(current) : '');
  /** What one cannot pick inside of. */
  const limit = () => {
    if (current?.localName === 'iframe' || current?.localName === 'frame') return PICK.frame;
    const hidesParts = current?.localName.includes('-') && !current.shadowRoot && !current.children.length;
    return hidesParts ? PICK.closed : '';
  };

  const outline = createOutline(bar.root, { onPoint: point, onChoose: choose });
  const tools = createTools(bar.root, bar.tools, act);

  function follow(): void {
    outline.show(holdsPage() ? current : undefined, words());
    outline.shields(holdsPage());
  }

  function render(): void {
    bar.tools.hidden = !enabled;
    bar.compact(enabled && mode !== 'browse');
    if (enabled) {
      tools.show({
        mode,
        element: words(),
        grade: target ? gradeText(target) : '',
        canSave: !!target && target.grade !== 'missing',
        note: note || (mode === 'pick' || mode === 'chosen' ? limit() : ''),
        barIsUp: bar.isUp(),
      });
    }
    follow();
  }

  function point(hit: Element): void {
    const meant = mode === 'pick' && pointed(hit);
    if (!meant || meant.element === current) return;
    ({ element: current, below } = meant);
    render();
  }

  /** Writes the selectors of the outlined element, and says what was chosen. */
  function take(): void {
    if (!current) return;
    target = describeElement(current);
    mode = 'chosen';
    note = '';
    render();
    bar.announce([PICK.chosen(words()), gradeText(target), limit()].join(' '));
  }

  function choose(hit: Element): void {
    const meant = (mode === 'pick' || mode === 'chosen') && pointed(hit);
    if (!meant) return;
    ({ element: current, below } = meant);
    take();
  }

  /** The element to start from: under the mouse, else the one with the focus, else the first one. */
  function first(): Element | undefined {
    const known = [lastPointed, document.activeElement].find((element) => element?.isConnected && isShown(element) && pointed(element));
    if (!known) return kids(document.body)[0];
    const meant = pointed(known)!;
    below = meant.below;
    return meant.element;
  }

  function begin(): void {
    mode = 'pick';
    target = undefined;
    note = '';
    below = [];
    current = first();
    render();
    bar.announce(`${PICK.pick} ${words()}`);
  }

  function cancel(): void {
    mode = 'browse';
    current = target = undefined;
    note = '';
    render();
    bar.announce(PICK.browse);
  }

  function go(to: 'previous' | 'next' | 'parent' | 'child'): void {
    if (mode !== 'pick' && mode !== 'chosen') return;
    let found: Element | undefined;
    if (!current?.isConnected) {
      found = first();
    } else if (to === 'parent') {
      found = up(current);
      if (found) below.push(current);
    } else if (to === 'child') {
      const back = below.pop();
      found = back?.isConnected ? back : kids(current)[0];
    } else {
      found = sibling(current, to === 'next' ? 1 : -1);
      if (found) below = [];
    }
    if (!found) {
      return bar.announce({ previous: PICK.noPrevious, next: PICK.noNext, parent: PICK.noParent, child: PICK.noChild }[to]);
    }
    current = found;
    found.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    bar.avoid(found.getBoundingClientRect());
    if (mode === 'chosen') return take();
    render();
    bar.announce(`${words()} ${limit()}`);
  }

  async function keepPick(): Promise<void> {
    if (mode !== 'chosen' || !target || target.grade === 'missing') return;
    const { selectors, grade } = target;
    mode = 'saving';
    note = '';
    render();
    const result = await save({ selectors, grade });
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
    if (!enabled || !event.isTrusted) return;
    if (!holdsPage()) {
      if (event.type === 'pointermove' && !fromOurs(event)) lastPointed = targetOf(event);
      return;
    }
    if (fromOurs(event)) return;
    event.stopImmediatePropagation();
    if (PREVENTED.has(event.type) && event.cancelable) event.preventDefault();
    const hit = targetOf(event);
    if (!hit) return;
    if (event.type === 'pointermove' || event.type === 'pointerover') point(hit);
    else if (event.type === 'click') choose(hit);
    // A disabled button or field gets no click.
    else if (event.type === 'pointerup' && hit.closest(':disabled')) choose(hit);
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
    if (!enabled || !event.isTrusted) return;
    const { key, type } = event;
    const starts = event.altKey && event.shiftKey && event.code === 'KeyP';
    if (!holdsPage()) {
      if (!starts) return;
    } else if (!starts && (key === 'Tab' || event.ctrlKey || event.metaKey || event.altKey || /^F\d/.test(key))) {
      // Tab leads to the bar, and the shortcuts of the browser stay.
      return;
    }
    const action = starts ? undefined : actionOf(key);
    // On a button of the bar, Enter and Space press it.
    if (fromOurs(event) && !starts && (!action || key === 'Enter' || key === ' ')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (type !== 'keydown' || event.repeat) return;
    if (starts) begin();
    else if (action) act(action);
  }

  for (const type of EVENTS) addEventListener(type, onPage, { capture: true, passive: false });
  for (const type of ['keydown', 'keypress', 'keyup']) addEventListener(type, onKey as EventListener, true);
  addEventListener('scroll', follow, true);
  addEventListener('resize', follow);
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
    },
  };
}
