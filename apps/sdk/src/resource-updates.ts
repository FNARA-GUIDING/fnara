import type { ButtonAction, ProductUpdate, UpdateReaction } from '@fnara/contracts';
import { renderBlocks } from './blocks.js';
import { createChoices, createView, type Detail } from './detail.js';
import { button, el } from './dom.js';
import { textOn } from './layer.js';
import type { News } from './news.js';
import type { PlayerContext } from './players.js';
import type { createTexts } from './texts.js';

export const UPDATE_WORDS = {
  en: { isNew: 'Not seen yet', opinion: 'What do you think?', love: 'Love it', neutral: 'It is okay', sad: 'Not for me' },
  ar: { isNew: 'لم تشاهده بعد', opinion: 'ما رأيك؟', love: 'أعجبني كثيرًا', neutral: 'لا بأس به', sad: 'لم يعجبني' },
  fr: { isNew: 'Pas encore vu', opinion: 'Qu’en pensez-vous ?', love: 'J’adore', neutral: 'Ça va', sad: 'Pas pour moi' },
};

export const UPDATE_CSS = `
.meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:13px;line-height:18px}
.meta span{padding:0 8px;border-radius:9px;font-weight:600;overflow-wrap:anywhere}
.unseen{position:relative;display:inline-block;width:9px;height:9px;margin-inline-end:7px;border-radius:50%;background:var(--fnara-color-accent)}
`;

const FACES: [UpdateReaction, string][] = [['love', '😍'], ['neutral', '😐'], ['sad', '🙁']];

type Words = (typeof UPDATE_WORDS)['en'] & { thanks: string; failed: string; again: string };

interface Options {
  context: PlayerContext;
  news: News;
  texts: ReturnType<typeof createTexts<Words>>;
  safe<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void;
  answers: Map<string, unknown>;
  back(): void;
  act(action: ButtonAction): void;
}

/** The list of product updates, and the view that shows one. */
export function createUpdates({ context, news, texts, safe, answers, back, act }: Options) {
  const { reader, words, language, writeAt } = texts;
  const { view, body } = createView(words.back, safe(back));
  let current: string | undefined;
  /** The marks in the list, to bring them in line each time the panel opens. */
  const marks: (() => void)[] = [];

  const pathOf = ({ id }: ProductUpdate) => `updates.${id}`;

  function meta(update: ProductUpdate): HTMLElement {
    const line = el('span', 'meta');
    const date = el('time', '', new Date(update.publishAt).toLocaleDateString(language.code, { dateStyle: 'medium' }));
    date.dateTime = update.publishAt;
    line.append(date);
    for (const { id, text, color } of update.labels) {
      const label = writeAt(el('span'), `${pathOf(update)}.labels.${id}.text`, text);
      label.style.background = color;
      label.style.color = textOn(color);
      line.append(label);
    }
    return line;
  }

  function line(update: ProductUpdate, open: (id: string) => void): HTMLElement {
    const element = button('item', '', safe(() => open(update.id)));
    const label = el('span');
    const title = el('b');
    // A dot and not the word "New": many have a label with that name.
    const mark = el('span', 'unseen');
    mark.append(el('span', 'status', words.isNew));
    marks.push(() => (news.isNew(update) ? title.prepend(mark) : mark.remove()));
    title.append(writeAt(el('span'), `${pathOf(update)}.title`, update.title));
    label.append(title, meta(update));
    if (update.summary) label.append(writeAt(el('small'), `${pathOf(update)}.summary`, update.summary));
    element.append(label);
    return element;
  }

  function contentOf(update: ProductUpdate): HTMLElement[] {
    const path = pathOf(update);
    const parts = [meta(update)];
    if (update.summary) parts.push(writeAt(el('p'), `${path}.summary`, update.summary));
    if (update.cover) {
      const cover = el('img');
      cover.alt = update.cover.alt && (reader.translate(`${path}.cover.alt`) ?? update.cover.alt);
      cover.src = update.cover.url;
      parts.push(cover);
    }
    parts.push(...renderBlocks(update.blocks, `${path}.blocks`, reader, safe(act)));
    const { reactToUpdate } = context;
    if (reactToUpdate) {
      parts.push(createChoices({
        label: words.opinion,
        choices: FACES.map(([value, text]) => ({ value, text, name: words[value] })),
        answers,
        key: path,
        canTakeBack: true,
        words,
        safe,
        send: (reaction) => reactToUpdate({ updateId: update.id, reaction }),
      }));
    }
    return parts;
  }

  return {
    view,
    body,
    lines: (open: (id: string) => void) => news.updates.map((update) => line(update, open)),
    mark: () => marks.forEach((run) => run()),
    current: () => current,
    async open(id, isBack) {
      const update = news.updates.find((one) => one.id === id);
      if (!update) return;
      current = id;
      const title = writeAt(el('h2'), `${pathOf(update)}.title`, update.title);
      title.tabIndex = -1;
      body.replaceChildren(title, ...contentOf(update));
      body.scrollTop = 0;
      if (!isBack) title.focus({ preventScroll: true });
    },
    leave(): void {
      current = undefined;
      body.replaceChildren();
    },
  } satisfies Detail & Record<string, unknown>;
}
