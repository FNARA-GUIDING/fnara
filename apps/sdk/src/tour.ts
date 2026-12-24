import type { ButtonAction, TourFlow } from '@fnara/contracts';
import { center, place, type Rect } from '@fnara/ui-primitives';
import { openPage, opensHere, renderBlocks } from './blocks.js';
import { button, el } from './dom.js';
import { isVisible } from './finder.js';
import { createLayer, isTaken, mountLayer, removeLayer } from './layer.js';
import { createReader } from './language.js';
import { isOtherPage, watchLeaving } from './leaving.js';
import { locate, sleep } from './locate.js';
import type { Player } from './players.js';

/** How long a step looks for its element. */
const PATIENCE_MS = { wait: 15_000, center: 3000, skip: 0 };
/** After the person did something, or came to a page: the site needs a moment to show the result. */
const SETTLE_MS = 1000;
/** Always, after such an act: an app that just got a click still shows what it had. */
const REACT_MS = 100;
/** After the last key in a field that is long enough. */
const TYPING_MS = 1200;
/** Time to read a step before a mouse that already rests on the element counts, and for the site to put its focus somewhere. */
const HOVER_AFTER_MS = 500;
/**
 * A site can take its element away each time the card shows. When that happens this often in a short time, the element
 * counts as missing. The SDK also clicks no more often than this to open something for one step.
 */
const MAX_RETURNS = 5;
const RETURNS_MS = 10_000;
/** From pressing a button of the card to the click, a menu that closes on a press outside must not take the card with it. */
const PRESS_MS = 1000;
/** Around the bright element. */
const PADDING = 6;
const MAX_DOTS = 8;
/** Next to an element, then in the center. */
const WIDTHS = { small: [280, 380], medium: [340, 460], large: [420, 640] } as const;
const FIELD = 'input,textarea,select,[contenteditable]';
/** `:is`, because a browser that does not know `:modal` would throw. */
const MODAL = ':is(dialog:modal)';
/** Boxes of the site that may close when the focus or a press goes elsewhere. */
const DIALOG = `${MODAL},[role=dialog],[role=alertdialog],[popover]`;
const POPUP = `${DIALOG},dialog,[role=menu],[role=listbox]`;

/** The CSS `zoom` of the element and all around it. */
function zoomOf(element: Element): number {
  // Not in Chrome before 128 and Safari before 26.4.
  if (element.currentCSSZoom) return element.currentCSSZoom;
  let zoom = 1;
  for (let at: Element | null = element; at; at = at.parentElement) zoom *= +getComputedStyle(at).zoom || 1;
  return zoom;
}

/** Where the element is in this window, also from inside an iframe. */
function rectOf(element: Element): Rect {
  const frame = element.ownerDocument !== document && element.ownerDocument.defaultView?.frameElement;
  const zoom = frame ? zoomOf(frame) : 1;
  // Browsers without `currentCSSZoom` leave the zoom out of a rect, and do not pass it on to what is in an iframe.
  const scale = element.currentCSSZoom ? zoom : zoomOf(element);
  const rect = element.getBoundingClientRect();
  const around = frame && rectOf(frame);
  return {
    left: rect.left * scale + (around ? around.left + frame.clientLeft * zoom : 0),
    top: rect.top * scale + (around ? around.top + frame.clientTop * zoom : 0),
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

/** What the person sees: less than the window when a phone shows its keyboard. */
function viewRect(): Rect {
  const view = globalThis.visualViewport;
  if (!view) return { left: 0, top: 0, width: innerWidth, height: innerHeight };
  return { left: view.offsetLeft, top: view.offsetTop, width: view.width, height: view.height };
}

function moveTo(element: HTMLElement, { left, top }: { left: number; top: number }): void {
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
}

/** The open modal dialog of the site that is above the others: a point hits nothing outside of it, because that is dead. */
function topDialog(): Element | null | undefined {
  return document.elementFromPoint?.(0, 0)?.closest(MODAL) ?? [...document.querySelectorAll(MODAL)].pop();
}

/** What has the focus, also inside a shadow root of the page. */
function focused(): Element | null {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element === document.body ? null : element;
}

/** Only one tour is on the page. This makes room for another. */
let closeOpenTour: (() => void) | undefined;

export const playTour: Player<TourFlow> = (flow, context) => {
  if (!context.asked && (closeOpenTour || isTaken())) return undefined;
  closeOpenTour?.();

  const { steps, showBack, showProgress } = flow.content;
  const reader = createReader(context.release);
  const { words } = reader;
  const layer = createLayer(context.release.theme, reader.language);
  layer.classList.add('solo');
  /** Says the steps that do not take the focus. */
  const status = el('div', 'status');
  status.setAttribute('role', 'status');
  layer.append(status);
  mountLayer(context.root(), layer);

  /** Indexes of the steps the person saw before this one. */
  const trail = context.steps.map((id) => steps.findIndex((step) => step.id === id)).filter((i) => i >= 0);
  let index = trail.pop() ?? 0;
  let saved = context.steps;
  let shown = saved.length > 0;
  let ended = false;
  /** Aborted as soon as the current step is over. */
  let run = new AbortController();
  /** Aborted at the end of the tour. */
  const life = new AbortController();
  const leaving = watchLeaving(life.signal);
  /** Of the current step: when its element went away, and how often the SDK clicked to open something. */
  let returns: number[] = [];
  let clicks = 0;
  let countedFor = index;
  let pressedAt = 0;
  let card: HTMLDialogElement | undefined;
  let body: HTMLElement;
  let arrow: HTMLElement;
  let spot: HTMLElement | undefined;
  let target: Element | undefined;
  let shownAt = 0;
  /** The person moved the focus to the element, which counts as hovering. */
  let cameByFocus = false;
  let frame = 0;
  let focusBefore: Element | null = null;
  /** The box of the site that opened around the element. The next steps may be in it too. */
  let popup: Element | undefined;

  /** An error in here must not leave a dark page behind. */
  const fail = () => {
    remove();
    context.ended();
  };
  const safe =
    <A extends unknown[]>(action: (...args: A) => void | Promise<void>) =>
    (...args: A) => {
      try {
        action(...args)?.catch(fail);
      } catch {
        fail();
      }
    };

  function hide(): void {
    for (const part of [card, spot]) part?.remove();
    card = spot = target = undefined;
    status.textContent = '';
  }

  function remove(): void {
    ended = true;
    run.abort();
    cancelAnimationFrame(frame);
    life.abort();
    hide();
    removeLayer(layer);
    // Unless the person already went on to something else.
    if (!focused()) (focusBefore as HTMLElement | null)?.focus?.({ preventScroll: true });
    if (closeOpenTour === replace) closeOpenTour = undefined;
  }

  /** Without a type the tour got lost: it is not over, and goes on from here when it comes up again. */
  function end(type?: 'guide_completed' | 'guide_dismissed'): void {
    if (ended) return;
    const stepId = steps[index]!.id;
    remove();
    if (type === 'guide_dismissed') context.emit({ type, stepId });
    else if (type) context.emit({ type });
    context.saveSteps(type ? [] : saved, false);
    context.ended();
  }
  const dismiss = safe(() => end('guide_dismissed'));
  const replace = safe(() => end(shown ? 'guide_dismissed' : undefined));

  const onKey = safe((event: KeyboardEvent) => {
    if (!card || event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    // One key, one thing: a dialog of the site stays open.
    event.preventDefault();
    dismiss();
  });

  /** The person got to this step. Saved at once: the page may be about to go away. */
  function save(): void {
    saved = [...trail, index].map((i) => steps[i]!.id);
    context.saveSteps(saved, true);
  }

  /** The person did what the step asks for. `acted`: on the site, which now has to react. */
  function next(acted: boolean): void {
    if (index + 1 >= steps.length) return end('guide_completed');
    trail.push(index++);
    save();
    show({ acted });
  }

  /** Over a step that cannot show, or must not. */
  function pass(completes: boolean, acted: boolean): void {
    if (index + 1 >= steps.length) return end(completes ? 'guide_completed' : undefined);
    index++;
    show({ acted });
  }

  function act(action: ButtonAction): void {
    if (action.type === 'next') next(false);
    else if (action.type === 'done') end('guide_completed');
    else if (action.type === 'close') end('guide_dismissed');
    else if (action.type === 'start_flow') {
      end('guide_dismissed');
      context.startFlow(action.flowId);
    } else {
      if (opensHere(action)) {
        if (isOtherPage(action.url)) leaving.begin();
        next(true);
      }
      openPage(action);
    }
  }

  interface ShowOptions {
    acted?: boolean;
    /** The person came back to this step from that one. */
    backFrom?: number;
    /** The step was on the page, and its element went away. */
    again?: boolean;
  }

  const show = safe(async ({ acted = false, backFrom, again = false }: ShowOptions): Promise<void> => {
    hide();
    run.abort();
    run = new AbortController();
    const { signal } = run;
    if (countedFor !== index) {
      countedFor = index;
      returns = [];
      clicks = 0;
    }
    const { id, element, skipWhen, reveal, onMissing } = steps[index]!;
    const focusAtStart = focused();
    const settleMs = acted ? SETTLE_MS : 0;
    const look = (what: typeof element & object, timeoutMs: number, how?: typeof reveal) =>
      locate(what, { find: context.find, waitFor: context.waitFor, timeoutMs, signal, onClick: () => clicks++, ...(how && clicks < MAX_RETURNS && { reveal: how }) });

    if (acted) await sleep(REACT_MS);
    await leaving.settled(signal);
    if (signal.aborted) return;
    if (skipWhen && !again && backFrom === undefined) {
      const isThere = await look(skipWhen.element, skipWhen.is === 'absent' ? settleMs : 0);
      const isSkipped = !!isThere === (skipWhen.is === 'present');
      await leaving.settled(signal, isSkipped);
      if (signal.aborted) return;
      if (isSkipped) return pass(true, acted);
    }
    let found: Element | undefined;
    if (element) {
      const patience = backFrom === undefined ? PATIENCE_MS[onMissing] : SETTLE_MS;
      if (!again || returns.length < MAX_RETURNS) found = await look(element, Math.max(patience, reveal || again ? SETTLE_MS : settleMs), reveal);
      if (!found) await leaving.settled(signal, true);
      if (signal.aborted) return;
      if (!found) {
        if (backFrom !== undefined) {
          index = backFrom;
          save();
          return show({});
        }
        context.emit({ type: 'guide_lost', stepId: id });
        if (onMissing !== 'center') return pass(false, acted);
      }
    }
    open(found, focusAtStart, acted || !!reveal);
    if (!shown) context.emit({ type: 'guide_shown' });
    shown = true;
    if (!again) context.emit({ type: 'step_viewed', stepId: id });
    save();
  });

  const stepLabel = () => words.step.replace('{n}', `${index + 1}`).replace('{total}', `${steps.length}`);

  function progress(): HTMLElement {
    const dots = el('span', 'dots', steps.length > MAX_DOTS ? `${index + 1} / ${steps.length}` : undefined);
    if (steps.length <= MAX_DOTS) dots.append(...steps.map((_, i) => el('i', i <= index ? 'on' : '')));
    dots.setAttribute('role', 'img');
    dots.setAttribute('aria-label', stepLabel());
    return dots;
  }

  /**
   * Many a menu or popover closes when the focus leaves it. If it has the focus, the card must not take it.
   * `moved`: the person or the SDK just opened something.
   */
  function keepsFocus(element: Element, focusAtStart: Element | null, moved: boolean): boolean {
    if (popup && !popup.contains(element)) popup = undefined;
    popup = element.closest(POPUP) ?? popup;
    // Not `contains`: the focus can be in a shadow root or an iframe in there.
    if (popup?.matches(':focus-within')) return true;
    const focus = focused();
    if (!focus) return false;
    // Some leave the focus on the button that opened them.
    if (focus.matches('[aria-expanded=true]') && (popup || moved || document.getElementById(focus.getAttribute('aria-controls') ?? '')?.contains(element))) return true;
    if (!moved || focus === focusAtStart) return false;
    // It does not say that it is a popup, but the focus went there while it opened: the box around both, without the opener.
    let box: Element | null = element;
    while (box && !box.contains(focus)) box = box.parentElement;
    if (box && box !== document.body && !box.contains(focusAtStart)) popup = box;
    return !!popup || !!steps[index]!.reveal;
  }

  /**
   * Into the top layer: a page that moves, filters or cuts off its body, or a dialog, would do the same to the card.
   *
   * Everything outside an open modal dialog is dead, so the card goes in there too, unless it is a modal dialog itself.
   * Other dialogs and popovers stay open while the person uses the card, because it is inside.
   */
  function moveHost(element: Element | undefined, isModal: boolean): void {
    const { host } = layer.getRootNode() as ShadowRoot & { host: HTMLElement };
    const hasTopLayer = 'showPopover' in host;
    // Without the top layer, a box that scrolls would cut off the card.
    // From inside an iframe the card would not see the window.
    const box = element?.ownerDocument === document && element.closest(hasTopLayer ? DIALOG : MODAL);
    const dialog = box || (!isModal && topDialog());
    if (!dialog && host.parentNode === document.body && (!hasTopLayer || host.matches(':popover-open'))) return;
    (dialog || document.body).append(host);
    // For a dialog each time again: one that was closed and opened again is above what was there before.
    host.popover = 'manual';
    host.showPopover?.();
    // It may be open again before the next frame, with the card below it.
    if (dialog) dialog.addEventListener('close', safe(comeBack), { signal: run.signal });
  }

  function open(found: Element | undefined, focusAtStart: Element | null, moved: boolean): void {
    const step = steps[index]!;
    const parts = renderBlocks(step.blocks, `flows.${flow.id}.content.steps.${step.id}.blocks`, reader, safe(act));
    const lines = parts.filter((part) => /^(H2|P)$/.test(part.tagName));

    let foot = parts[parts.length - 1]!;
    const extra: HTMLElement[] = [];
    if (showProgress && steps.length > 1) extra.push(progress());
    if (showBack && trail.length) extra.push(button('back', words.back, safe(back)));
    if (extra.length && foot.className !== 'row') parts.push((foot = el('div', 'row')));
    foot.prepend(...extra);

    card = el('dialog', 'card');
    card.tabIndex = -1;
    card.style.width = `${WIDTHS[step.size][found ? 0 : 1]}px`;
    card.setAttribute('aria-label', lines[0]?.textContent ?? stepLabel());
    lines.slice(1).forEach((line, i) => (line.id = `line-${i}`));
    card.setAttribute('aria-describedby', lines.slice(1).map((line) => line.id).join(' '));
    // The browser closes a modal dialog by itself, for example with the back button of a phone.
    card.addEventListener('close', dismiss);
    card.addEventListener('keydown', safe(onTab));
    card.addEventListener('mousedown', safe(keepFocus));
    // Not for the site: many a menu or dialog closes on a click outside of it.
    for (const type of ['pointerdown', 'mousedown', 'click']) card.addEventListener(type, (event) => event.stopPropagation());
    card.addEventListener('pointerdown', () => (pressedAt = Date.now()));
    const close = button('close', '', dismiss);
    close.setAttribute('aria-label', words.close);
    body = el('div', 'body');
    body.append(...parts);
    arrow = el('span', 'arrow');
    card.append(arrow, close, body);

    // Without an element, a dim page can wait: a modal dialog keeps the keyboard and the clicks in the card.
    const isModal = !found && step.dim && !!card.showModal;
    moveHost(found, isModal);
    if (found) {
      spot = el('div', `spot ${step.dim ? 'dark' : ''}`);
      layer.append(spot);
    }
    layer.append(card);
    const before = focused();
    if (!layer.contains(before)) focusBefore = before ?? focusBefore;
    if (isModal) card.showModal();
    else card.setAttribute('open', '');
    shownAt = Date.now();
    cameByFocus = false;
    if (found) attach(found);
    const field = step.advance.type === 'input' && fieldOf(found);
    if (field) field.focus({ preventScroll: true });
    if (field || (found && keepsFocus(found, focusAtStart, moved))) {
      const { signal } = run;
      // The layer may just have moved, and a screen reader says only what changes later.
      setTimeout(() => {
        if (!signal.aborted) status.textContent = lines.map((line) => line.textContent).join('. ');
      }, REACT_MS);
    }
    else card.focus({ preventScroll: true });
    update();
  }

  /** A press on the card leaves the focus in the field or menu of the site: a field would count as done, a menu would close. */
  function keepFocus(event: MouseEvent): void {
    if (!(layer.getRootNode() as ShadowRoot).activeElement) event.preventDefault();
  }

  function back(): void {
    const backFrom = index;
    index = trail.pop()!;
    save();
    show({ backFrom });
  }

  /** After the last button comes the element, not the end of the page, where the card is. */
  function onTab(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || event.shiftKey || !target) return;
    const stops = card!.querySelectorAll<HTMLElement>('button,iframe,[tabindex="0"]');
    if ((card!.getRootNode() as ShadowRoot).activeElement !== stops[stops.length - 1]) return;
    (target as HTMLElement).focus?.();
    if (focused() === target) event.preventDefault();
  }

  const fieldOf = (element?: Element) => (element?.matches(FIELD) ? element : element?.querySelector(FIELD)) as HTMLInputElement | null | undefined;

  /** Points the open card at the element, and listens for what moves the tour on. */
  function attach(element: Element): void {
    const { advance } = steps[index]!;
    const { signal } = run;
    target = element;

    const view = viewRect();
    const rect = rectOf(element);
    const isInView = rect.left >= view.left && rect.top >= view.top && rect.left + rect.width <= view.left + view.width && rect.top + rect.height <= view.top + view.height;
    element.scrollIntoView?.({
      // `nearest` still moves a scrolled box that hides the element.
      block: isInView ? 'nearest' : 'center',
      inline: 'nearest',
      behavior: globalThis.matchMedia?.('(prefers-reduced-motion: no-preference)').matches ? 'smooth' : 'instant',
    });

    // What happens in an iframe does not reach this window.
    const inner = element.ownerDocument.defaultView;
    if (inner !== window) inner?.addEventListener('keydown', onKey, { signal });

    // In the capture phase: the page may stop the event, or leave.
    const on = (type: string, action: (event: Event) => void) => element.addEventListener(type, safe(action), { capture: true, signal });
    // A touch screen has no hover.
    if (advance.type === 'click' || advance.type === 'hover') {
      on('click', (event) => {
        leaving.clicked(event as MouseEvent);
        next(true);
      });
    }
    // Not the focus that was there already, or that a menu puts on its first item when it opens.
    on('focusin', () => {
      cameByFocus = Date.now() - shownAt > HOVER_AFTER_MS;
    });
    if (advance.type !== 'input') return;

    const field = fieldOf(element);
    // Only the length counts. What the person typed is never kept.
    const isFilled = () => (field?.value ?? field?.textContent ?? '').trim().length >= advance.minLength;
    const commit = safe(() => {
      if (!signal.aborted && isFilled()) next(true);
    });
    let timer: ReturnType<typeof setTimeout>;
    on('input', () => {
      clearTimeout(timer);
      timer = setTimeout(commit, TYPING_MS);
    });
    on('keydown', (event) => {
      if ((event as KeyboardEvent).key === 'Enter' && !(event as KeyboardEvent).isComposing) commit();
    });
    // Not when the person goes to the card, to close it or to go back.
    // Asked afterwards: from inside an iframe the event does not say where the focus goes.
    on('focusout', () => {
      setTimeout(() => {
        if (document.activeElement !== (layer.getRootNode() as ShadowRoot).host) commit();
      });
    });
  }

  function update(): void {
    const { placement, advance } = steps[index]!;
    // The page may be zoomed. In here, a pixel is a pixel of the window.
    layer.style.zoom = `${1 / zoomOf((layer.getRootNode() as ShadowRoot).host.parentElement!)}`;
    const box = { width: card!.offsetWidth, height: body.scrollHeight };
    const view = viewRect();
    const rect = target && rectOf(target);
    const placed = rect && placement !== 'center' ? place(rect, box, view, placement) : undefined;
    const at = placed ?? center(box, view);
    // Without the top layer, a page that moves or filters its body has its own origin for what is fixed.
    const origin = card!.matches(MODAL) ? { left: 0, top: 0 } : layer.getBoundingClientRect();
    moveTo(card!, { left: at.left - origin.left, top: at.top - origin.top });
    body.style.maxHeight = `${at.height}px`;
    // A long text scrolls, and the keyboard has to get there too. -1 and not nothing: it may have the focus.
    body.tabIndex = box.height > at.height ? 0 : -1;
    arrow.hidden = true;
    if (rect && spot) {
      moveTo(spot, { left: rect.left - PADDING - origin.left, top: rect.top - PADDING - origin.top });
      spot.style.width = `${rect.width + 2 * PADDING}px`;
      spot.style.height = `${rect.height + 2 * PADDING}px`;
    }
    if (rect && placed) pointAt(rect, placed);
    if (advance.type === 'hover' && Date.now() - shownAt > HOVER_AFTER_MS && target?.matches(cameByFocus ? ':hover,:focus-within' : ':hover')) next(true);
  }

  /** The arrow, unless the card had to cover the element. */
  function pointAt(rect: Rect, { side, left, top, width, height }: ReturnType<typeof place>): void {
    const isBeside = side === 'left' || side === 'right';
    arrow.hidden =
      left < rect.left + rect.width && rect.left < left + width && top < rect.top + rect.height && rect.top < top + height;
    const along = (from: number, size: number, start: number, length: number) =>
      Math.max(14, Math.min(from + size / 2 - start - 7, length - 28));
    moveTo(arrow, {
      left: isBeside ? (side === 'right' ? -7 : width - 7) : along(rect.left, rect.width, left, width),
      top: isBeside ? along(rect.top, rect.height, top, height) : side === 'bottom' ? -7 : height - 7,
    });
  }

  function comeBack(): void {
    const now = Date.now();
    returns = [...returns.filter((at) => now - at < RETURNS_MS), now];
    // A step without an element cannot be missing. The site does not want the tour.
    if (returns.length >= MAX_RETURNS && !target) return end();
    show({ again: true });
  }

  /** Every frame: the element moves with the page, and may go away. */
  const follow = safe(() => {
    frame = requestAnimationFrame(follow);
    if (!card) return;
    if (!layer.isConnected) {
      // The site replaced the whole page.
      mountLayer(context.root(), layer);
      return comeBack();
    }
    if (target && !isVisible(target)) {
      if (Date.now() - pressedAt < PRESS_MS) return;
      const other = context.find(steps[index]!.element!);
      if (!isVisible(other)) return comeBack();
      attach(other);
    }
    update();
  });

  closeOpenTour = replace;
  // On the way up: a menu of the page that closes on Escape goes first.
  addEventListener('keydown', onKey, { signal: life.signal });
  follow();
  show({ acted: true });

  return {
    stop: remove,
    onRoute: safe(() => {
      leaving.stays();
      // Still looking for the element: it may be on this page, so the time starts again.
      if (!card) show({ acted: true });
    }),
  };
};
