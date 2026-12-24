import type { ChecklistFlow, ChecklistItem, Release } from '@fnara/contracts';
import { addStyles, BANNER_ROOT_ID } from '@fnara/ui-primitives';
import { openPage } from './blocks.js';
import { button, el } from './dom.js';
import { createReader } from './language.js';
import { createLayer, mountLayer, removeLayer } from './layer.js';
import type { Player } from './players.js';

/** To the edges of the window, and between two buttons in the same corner. */
const GAP = 16;
/** How often it looks what else is in its corner, and whether the site left it on the page. */
const LOOK_EVERY_MS = 300;
/** A site that takes it away this often does not want it. */
const MAX_RETURNS = 10;
/** After a new address, the rules may start the same list again at once. Then it is open if it was. */
const REOPEN_MS = 2000;

interface Words {
  progress: string;
  done: string;
  hide: string;
}

/** Here and not with the other words, so that the core stays small. */
const WORDS: { [code: string]: Words } = {
  en: { progress: '{n} of {total} done', done: 'Done', hide: 'Hide this list' },
  ar: { progress: 'اكتمل {n} من {total}', done: 'تم', hide: 'إخفاء هذه القائمة' },
  fr: { progress: '{n} sur {total} terminées', done: 'Terminé', hide: 'Masquer cette liste' },
};

const CSS = `
.corner{position:fixed;display:flex;flex-direction:column-reverse;gap:10px;pointer-events:none;max-width:calc(100vw - 32px)}
.corner>*{pointer-events:auto}
.corner{align-items:flex-start}
/* Margins, because align-items turns around with the reading direction and the corner does not. */
.bottom-right{right:16px}
.bottom-right>*{margin-left:auto}
.bottom-left{left:16px}
.bottom-left>*{margin-right:auto}
.launcher{display:flex;align-items:center;gap:10px;max-width:100%;min-height:44px;padding:8px 16px;font-weight:600;border-radius:22px;color:var(--on-accent);background:var(--fnara-color-accent);box-shadow:0 0 0 1px rgba(30,20,70,.12),0 6px 18px rgba(30,20,70,.24)}
.launcher .name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.launcher:focus-visible{outline:2px solid var(--fnara-color-fg);outline-offset:2px;box-shadow:0 0 0 2px var(--fnara-color-bg)}
.list{position:relative;inset:auto;width:360px;max-width:100%}
.list[hidden]{display:none}
.list .body{max-height:calc(100vh - 110px);max-height:calc(100dvh - 110px)}
.bar{height:6px;border-radius:3px;background:rgba(30,26,53,.16);overflow:hidden}
.bar i{display:block;height:100%;border-radius:inherit;background:var(--fnara-color-accent)}
ul{display:grid;gap:4px;margin:0;padding:0;list-style:none}
.item{display:flex;gap:12px;width:100%;padding:8px;text-align:start;border-radius:8px}
button.item:hover{background:rgba(30,26,53,.07)}
.item>span{min-width:0;overflow-wrap:anywhere}
.item small{display:block;font-size:13px;line-height:18px;font-weight:400;opacity:.86}
.item b{display:block;font-weight:600}
.tick{position:relative;flex:none;width:22px;height:22px;border-radius:50%;box-shadow:inset 0 0 0 2px rgba(30,26,53,.6)}
.is-done .tick{background:var(--fnara-color-accent);box-shadow:none}
.is-done .tick::after{content:"";position:absolute;left:8px;top:4px;width:5px;height:10px;border:solid var(--on-accent);border-width:0 2px 2px 0;transform:rotate(45deg)}
.is-done b{text-decoration:line-through;font-weight:400}
.hide{justify-self:start;min-height:28px;padding:2px 4px;font-size:13px;text-decoration:underline}
.finished{font-weight:600;opacity:1}
`;

let reopen: { id: string; at: number } | undefined;

/** The texts of a checklist, in the language of the reader. */
function createTexts(release: Release, flow: ChecklistFlow) {
  const reader = createReader(release);
  const { main, language, translate } = reader;
  return {
    language,
    words: { ...reader.words, ...(WORDS[language.code.toLowerCase().split('-')[0]!] ?? WORDS.en!) },
    /** `path` goes on from the content of the flow. */
    write<E extends HTMLElement>(element: E, path: string, text: string): E {
      const translated = translate(`flows.${flow.id}.content.${path}`);
      // Read in its own language: a line without a translation may run the other way.
      if (translated === null && language !== main) Object.assign(element, { lang: main.code, dir: main.direction });
      element.textContent = translated ?? text;
      return element;
    },
  };
}

export const playChecklist: Player<ChecklistFlow> = (flow, context) => {
  const { items, title, text, corner, finishedMessage } = flow.content;
  const { language, words, write } = createTexts(context.release, flow);
  const layer = createLayer(context.release.theme, language);
  const life = new AbortController();
  const { signal } = life;
  let returns = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let offset = -1;

  const box = el('div', `corner ${corner}`);
  /** The resource center has a button in a corner too, and marks it the same way. The one that came later goes above. */
  box.dataset.corner = corner;
  const launcher = button('launcher', '', () => {});
  const amount = el('span');
  amount.setAttribute('aria-hidden', 'true');
  /** The same in words, for a screen reader. */
  const spoken = el('span', 'status');
  const name = write(el('span', 'name'), 'title', title);
  launcher.append(name, amount, spoken);
  const card = el('dialog', 'card list');
  card.id = `list-${flow.id}`;
  card.tabIndex = -1;
  card.hidden = true;
  card.setAttribute('aria-label', name.textContent!);
  launcher.setAttribute('aria-controls', card.id);
  const status = el('div', 'status');
  status.setAttribute('role', 'status');
  const body = el('div', 'body');
  const bar = el('div', 'bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', name.textContent!);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', `${items.length}`);
  const fill = el('i');
  bar.append(fill);
  const finished = el('p', 'finished');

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

  const isFinished = () => {
    const done = context.doneItems();
    return items.every(({ id }) => done.includes(id));
  };

  function toggle(isOpen: boolean, takesFocus: boolean): void {
    // The message was read. There is nothing left to do here.
    if (!isOpen && isFinished()) return end();
    card.hidden = !isOpen;
    card.toggleAttribute('open', isOpen);
    launcher.setAttribute('aria-expanded', `${isOpen}`);
    if (takesFocus) (isOpen ? card : launcher).focus({ preventScroll: true });
  }

  function dismiss(): void {
    if (!isFinished()) context.emit({ type: 'guide_dismissed' });
    end();
  }

  function run(item: ChecklistItem): void {
    context.itemClicked(item.id);
    const { action } = item;
    if (action.type === 'none') return;
    if (action.type === 'open_page') return openPage(action);
    // It wants the screen for itself.
    toggle(false, false);
    context.startFlow(action.flowId);
  }

  const rows = items.map((item) => {
    const path = `items.${item.id}`;
    const row = el('li');
    // Without anything to click, a button would promise something.
    const isButton = item.action.type !== 'none' || item.doneWhen.type === 'item_clicked';
    const line = isButton ? button('item', '', safe(() => run(item))) : el('div', 'item');
    const label = el('span');
    label.append(write(el('b'), `${path}.title`, item.title));
    if (item.text) label.append(write(el('small'), `${path}.text`, item.text));
    const state = el('span', 'status');
    label.append(state);
    line.append(el('span', 'tick'), label);
    row.append(line);
    return { id: item.id, line, state };
  });

  let wasDone: number | undefined;
  const update = safe(() => {
    const done = context.doneItems();
    let count = 0;
    for (const { id, line, state } of rows) {
      const isDone = done.includes(id);
      if (isDone) count++;
      line.classList.toggle('is-done', isDone);
      state.textContent = isDone ? words.done : '';
    }
    const said = words.progress.replace('{n}', `${count}`).replace('{total}', `${items.length}`);
    amount.textContent = `${count}/${items.length}`;
    spoken.textContent = said;
    bar.setAttribute('aria-valuenow', `${count}`);
    bar.setAttribute('aria-valuetext', said);
    fill.style.width = `${(100 * count) / items.length}%`;
    const isOver = count === items.length;
    finished.hidden = !isOver;
    hide.hidden = isOver;
    if (isOver && !finished.textContent) write(finished, 'finishedMessage', finishedMessage);
    // Not when it comes to the page: that is no news.
    if (wasDone !== undefined && count > wasDone) {
      status.textContent = isOver ? finished.textContent : said;
      // The person just finished the last one, maybe with the list closed.
      if (isOver && card.hidden) toggle(true, false);
    }
    wasDone = count;
  });

  const close = button('close', '', safe(() => toggle(false, true)));
  close.setAttribute('aria-label', words.close);
  const hide = button('hide', words.hide, safe(dismiss));
  const list = el('ul');
  list.append(...rows.map(({ line }) => line.parentElement!));
  body.append(write(el('h2'), 'title', title), ...(text ? [write(el('p'), 'text', text)] : []), bar, finished, list, hide);
  card.append(close, body);
  launcher.onclick = safe(() => toggle(!card.open, true));
  // The last one is at the bottom: `column-reverse`, so that the Tab key goes from the button into the list.
  box.append(launcher, card);
  layer.append(status, box);
  card.addEventListener('keydown', safe((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    // One key, one thing: a dialog of the site stays open.
    event.preventDefault();
    event.stopPropagation();
    toggle(false, true);
  }));
  // The browser closes a dialog by itself, for example with the back button of a phone.
  card.addEventListener('close', safe(() => toggle(false, false)));
  // Not for the site: many a menu or dialog closes on a click outside of it.
  for (const type of ['pointerdown', 'mousedown', 'click']) box.addEventListener(type, (event) => event.stopPropagation());

  function mount(): void {
    const into = context.root();
    mountLayer(into, layer);
    // After the shared styles, which these change.
    addStyles(into, CSS);
  }

  /** Above a banner at the bottom, and above the other button in this corner. */
  function settle(): void {
    const root = layer.getRootNode() as ShadowRoot;
    const banner = document.getElementById(BANNER_ROOT_ID)?.shadowRoot?.querySelector('.banner.bottom');
    let from = GAP + (banner?.getBoundingClientRect().height ?? 0);
    for (const other of root.querySelectorAll<HTMLElement>(`[data-corner="${corner}"]`)) {
      if (other === box) break;
      // Only the button counts. What it opens lies over this list.
      const button = other.querySelector('button') ?? other;
      from = Math.max(from, innerHeight - button.getBoundingClientRect().top + GAP / 2);
    }
    if (from !== offset) box.style.bottom = `${(offset = from)}px`;
    body.tabIndex = body.scrollHeight > body.clientHeight ? 0 : -1;
  }

  const keep = safe(() => {
    if (!layer.isConnected) {
      if (++returns > MAX_RETURNS) return end();
      mount();
    }
    const { host } = layer.getRootNode() as ShadowRoot;
    const root = host.shadowRoot!;
    // A tour that is over can leave it in a dialog of the site, which would take the list with it.
    if (host.parentNode !== document.body && !root.querySelector('.solo')) {
      host.removeAttribute('popover');
      document.body.append(host);
    }
    settle();
  });

  let isPlaying = false;
  safe(() => {
    mount();
    context.emit({ type: 'guide_shown' });
    update();
    const isBack = reopen?.id === flow.id && Date.now() - reopen.at < REOPEN_MS;
    reopen = undefined;
    toggleAtStart(isBack);
    settle();
    timer = setInterval(keep, LOOK_EVERY_MS);
    // Another tab ticked something off.
    addEventListener('storage', update, { signal });
    addEventListener('resize', safe(settle), { signal });
    isPlaying = true;
  })();
  if (!isPlaying) return undefined;

  /** Someone who asked for it wants to see the list, not a button. So does someone with nothing left to do. */
  function toggleAtStart(isBack: boolean): void {
    if (context.asked) toggle(true, true);
    else if (isBack || isFinished()) toggle(true, false);
    else launcher.setAttribute('aria-expanded', 'false');
  }

  return {
    stop: remove,
    onItems: update,
    onAsked: safe(() => toggle(true, true)),
    onRoute: safe(() => {
      // The rules decide about the new page too. The core asks them right after this, and starts the list again.
      if (flow.targeting.trigger.type !== 'page_load' || context.asked) return;
      if (!card.hidden) reopen = { id: flow.id, at: Date.now() };
      end();
    }),
  };
};
