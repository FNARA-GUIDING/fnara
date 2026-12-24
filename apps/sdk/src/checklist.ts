import type { ChecklistFlow, ChecklistItem } from '@fnara/contracts';
import { openPage } from './blocks.js';
import { createCorner } from './corner.js';
import { button, el } from './dom.js';
import { createBar, PROGRESS } from './finished-items.js';
import type { Player } from './players.js';
import { createTexts } from './texts.js';

interface Words {
  progress: string;
  done: string;
  hide: string;
}

/** Here and not with the other words, so that the core stays small. */
const WORDS: { [code: string]: Words; en: Words } = {
  en: { progress: PROGRESS.en, done: 'Done', hide: 'Hide this list' },
  ar: { progress: PROGRESS.ar, done: 'تم', hide: 'إخفاء هذه القائمة' },
  fr: { progress: PROGRESS.fr, done: 'Terminé', hide: 'Masquer cette liste' },
};

const CSS = `
.list{width:360px}
.list .body{max-height:calc(100vh - 110px);max-height:calc(100dvh - 110px)}
.tick{position:relative;flex:none;width:22px;height:22px;border-radius:50%;box-shadow:inset 0 0 0 2px rgba(30,26,53,.6)}
.is-done .tick{background:var(--fnara-color-accent);box-shadow:none}
.is-done .tick::after{content:"";position:absolute;left:8px;top:4px;width:5px;height:10px;border:solid var(--on-accent);border-width:0 2px 2px 0;transform:rotate(45deg)}
.is-done b{text-decoration:line-through;font-weight:400}
.hide{justify-self:start;min-height:28px;padding:2px 4px;font-size:13px;text-decoration:underline}
.finished{font-weight:600;opacity:1}
`;

export const playChecklist: Player<ChecklistFlow> = (flow, context) => {
  const { items, title, text, corner, finishedMessage } = flow.content;
  const { language, words, write } = createTexts(context.release, flow, WORDS);
  const { layer, box, launcher, signal, safe, remove, end, show, leavePage } = createCorner({
    flow,
    context,
    language,
    corner,
    css: CSS,
    settled: () => (body.tabIndex = body.scrollHeight > body.clientHeight ? 0 : -1),
  });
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
  const { bar, show: showCount } = createBar(name.textContent!, words.progress, items.length);
  const finished = el('p', 'finished');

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
    const said = showCount(count);
    amount.textContent = `${count}/${items.length}`;
    spoken.textContent = said;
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
  box.append(card);
  layer.prepend(status);
  card.addEventListener('keydown', safe((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    // One key, one thing: a dialog of the site stays open.
    event.preventDefault();
    event.stopPropagation();
    toggle(false, true);
  }));
  // The browser closes a dialog by itself, for example with the back button of a phone.
  card.addEventListener('close', safe(() => toggle(false, false)));
  /** Someone who asked for it wants to see the list, not a button. So does someone with nothing left to do. */
  const isPlaying = show((isBack) => {
    context.emit({ type: 'guide_shown' });
    update();
    if (context.asked) toggle(true, true);
    else if (isBack || isFinished()) toggle(true, false);
    // Another tab ticked something off.
    addEventListener('storage', update, { signal });
  });
  if (!isPlaying) return undefined;

  return {
    stop: remove,
    onItems: update,
    onAsked: safe(() => toggle(true, true)),
    onRoute: () => leavePage(!card.hidden),
  };
};
