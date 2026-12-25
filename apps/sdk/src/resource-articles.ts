import type { ArticleCollection, ArticleEntry, ArticleFile, ArticleSearchFile, ButtonAction } from '@fnara/contracts';
import { openPage, renderBlocks } from './blocks.js';
import { button, el } from './dom.js';
import { fetchJson } from './fetch-json.js';
import type { PlayerContext } from './players.js';
import { renderHtml } from './rich-text.js';
import type { createTexts } from './texts.js';

export const ARTICLE_WORDS = {
  en: { helpful: 'Was this helpful?', yes: 'Yes', no: 'No', thanks: 'Thank you for telling us.', failed: 'That did not work.', again: 'Try again', loading: 'Loading' },
  ar: { helpful: 'هل كان هذا مفيدًا؟', yes: 'نعم', no: 'لا', thanks: 'شكرًا لإخبارنا.', failed: 'لم ينجح ذلك.', again: 'حاول مرة أخرى', loading: 'جارٍ التحميل' },
  fr: { helpful: 'Cela vous a-t-il aidé ?', yes: 'Oui', no: 'Non', thanks: 'Merci pour votre réponse.', failed: 'Cela n’a pas fonctionné.', again: 'Réessayer', loading: 'Chargement' },
};

export const ARTICLE_CSS = `
.article .body{gap:12px}
.article .body>h2{padding:0}
.article h2:focus{outline:0}
.article .top{padding:12px 46px 0 12px;padding-inline:12px 46px}
.article .body>[dir]:first-child{padding:0}
.text{display:grid;gap:10px;overflow-wrap:anywhere}
.text>*{margin:0}
.text :is(h2,h3,h4){font-size:15px;line-height:22px;font-weight:700;margin:6px 0 0;padding:0}
.text h2{font-size:16px}
.text :is(ul,ol){display:block;padding-inline-start:22px}
.text ul{list-style:disc}
.text ol{list-style:decimal}
.text li{margin:4px 0}
.article .text p{padding:0}
.panel .text a{color:inherit;text-decoration:underline}
.text blockquote{padding-inline-start:12px;border-inline-start:3px solid rgba(30,26,53,.3)}
.text :is(pre,code){font:13px/20px ui-monospace,monospace;background:rgba(30,26,53,.07);border-radius:4px}
.text code{padding:1px 4px}
.text pre{padding:10px;white-space:pre-wrap}
.text pre code{padding:0;background:none}
.callout{padding:10px 12px;border-radius:8px;border-inline-start:4px solid #1d4ed8;background:rgba(29,78,216,.08)}
.callout.tip{border-color:#166534;background:rgba(22,101,52,.08)}
.callout.warning{border-color:#b45309;background:rgba(180,83,9,.1)}
.helpful{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding-top:12px;border-top:1px solid rgba(30,26,53,.16)}
.helpful .button{margin:0}
.helpful [aria-pressed=true]{color:var(--on-accent);background:var(--fnara-color-accent)}
details{margin-top:4px}
details details{padding-inline-start:12px}
summary{padding:8px;font-weight:600;border-radius:8px;cursor:pointer;overflow-wrap:anywhere}
summary:hover{background:rgba(30,26,53,.07)}
.panel summary:focus-visible{outline:2px solid;outline-offset:-2px}
`;

/** With more articles than this, the collections start closed. */
const MAX_OPEN = 12;

/** Files never change, so each is asked for once. A failed one is asked for again. */
const files = new Map<string, Promise<unknown>>();
function load<T>(url: string): Promise<T> {
  if (!files.has(url)) files.set(url, fetchJson(url).catch((error: unknown) => (files.delete(url), Promise.reject(error as Error))));
  return files.get(url) as Promise<T>;
}

type Texts = ReturnType<typeof createTexts<(typeof ARTICLE_WORDS)['en'] & { newTab: string }>>;

interface Options {
  context: PlayerContext;
  texts: Texts;
  safe<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void;
  /** Answers by article id, kept while the page changes. */
  answers: Map<string, boolean>;
  back(): void;
  startFlow(flowId: string): void;
}

export type Articles = ReturnType<typeof createArticles>;

/** The list of articles, and the view that shows one. */
export function createArticles({ context, texts, safe, answers, back, startFlow }: Options) {
  const { articles, languages } = context.release;
  const { reader, words, language, writeAt } = texts;
  const view = el('div', 'view article');
  view.hidden = true;
  const top = el('div', 'top');
  top.append(button('back', words.back, safe(back)));
  const body = el('div', 'body');
  view.append(top, body);
  let current: string | undefined;

  /** Translated files exist only for some articles. */
  function fileOf(all: Record<string, string>) {
    const code = all[language.code] ? language.code : languages.main.code;
    return { url: all[code]!, language: code === language.code ? language : languages.main };
  }

  const titleOf = (entry: ArticleEntry, element: HTMLElement) => writeAt(element, `articles.items.${entry.id}.title`, entry.title);

  function line(entry: ArticleEntry, open: (id: string) => void): HTMLElement {
    const element = button('item', '', safe(() => open(entry.id)));
    const label = el('span');
    label.append(titleOf(entry, el('b')));
    if (entry.summary) label.append(writeAt(el('small'), `articles.items.${entry.id}.summary`, entry.summary));
    element.append(label);
    return element;
  }

  function lines(entries: ArticleEntry[], open: (id: string) => void): HTMLElement[] {
    if (!entries.length) return [];
    const list = el('ul');
    for (const entry of entries) {
      const row = el('li');
      row.append(line(entry, open));
      list.append(row);
    }
    return [list];
  }

  /** All of them, in their collections. */
  function list(open: (id: string) => void): HTMLElement[] {
    const { collections, items } = articles;
    const collection = ({ id, title }: ArticleCollection): HTMLElement => {
      const element = el('details');
      element.open = items.length <= MAX_OPEN;
      element.append(
        writeAt(el('summary'), `articles.collections.${id}.title`, title),
        ...lines(items.filter(({ collectionId }) => collectionId === id), open),
        ...collections.filter(({ parentId }) => parentId === id).map(collection),
      );
      return element;
    };
    return [...lines(items.filter(({ collectionId }) => collectionId === undefined), open), ...collections.filter(({ parentId }) => parentId === undefined).map(collection)];
  }

  function act(action: ButtonAction): void {
    if (action.type === 'open_page') openPage(action);
    else if (action.type === 'start_flow') startFlow(action.flowId);
  }

  function contentOf({ blocks }: ArticleFile, written: typeof language): HTMLElement[] {
    // The file is in one language already, so there is nothing to look up.
    const inFile = { ...reader, main: written, translate: () => null };
    return blocks.flatMap((block) => {
      if (block.type !== 'html') return renderBlocks([block], '', inFile, safe(act));
      const element = renderHtml(block.html, words.newTab);
      return [Object.assign(element, { lang: written.code, dir: written.direction })];
    });
  }

  function question(articleId: string): HTMLElement[] {
    const { rateArticle } = context;
    if (!rateArticle) return [];
    const element = el('div', 'helpful');
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', words.helpful);
    const said = el('span');
    said.setAttribute('role', 'status');
    const mark = () => choices.forEach(([choice, helpful]) => choice.setAttribute('aria-pressed', `${answers.get(articleId) === helpful}`));
    const choose = (helpful: boolean) => {
      const before = answers.get(articleId);
      if (before === helpful) return;
      answers.set(articleId, helpful);
      mark();
      said.textContent = words.thanks;
      void rateArticle({ articleId, helpful }).catch(() => false).then(safe((isSaved: boolean) => {
        // Another answer may be on its way by now.
        if (isSaved || answers.get(articleId) !== helpful) return;
        if (before === undefined) answers.delete(articleId);
        else answers.set(articleId, before);
        mark();
        said.textContent = `${words.failed} ${words.again}.`;
      }));
    };
    const choices = ([[words.yes, true], [words.no, false]] as const).map(
      ([label, helpful]) => [button('button secondary', label, safe(() => choose(helpful))), helpful] as const,
    );
    mark();
    element.append(el('span', '', words.helpful), ...choices.map(([choice]) => choice), said);
    return [element];
  }

  function show(entry: ArticleEntry, isBack: boolean): Promise<void> {
    current = entry.id;
    const title = titleOf(entry, el('h2'));
    title.tabIndex = -1;
    const wait = el('p', '', words.loading);
    wait.setAttribute('role', 'status');
    body.replaceChildren(title, wait);
    body.scrollTop = 0;
    if (!isBack) title.focus({ preventScroll: true });
    const { url, language: written } = fileOf(entry.files);
    const isWanted = () => current === entry.id && title.isConnected;
    return load<ArticleFile>(url).then(
      safe((file: ArticleFile) => {
        if (!isWanted()) return;
        wait.replaceWith(...contentOf(file, written), ...question(entry.id));
        if (!isBack) context.articleViewed(entry.id);
      }),
      safe(() => {
        if (!isWanted()) return;
        wait.textContent = words.failed;
        const again = button('button secondary', words.again, safe(() => void show(entry, isBack)));
        const row = el('div', 'row');
        row.append(again);
        body.append(row);
      }),
    );
  }

  return {
    view,
    body,
    list,
    line,
    /** The text to search a title by. */
    textsOf: (entry: ArticleEntry) => ({
      title: reader.translate(`articles.items.${entry.id}.title`) ?? entry.title,
      summary: reader.translate(`articles.items.${entry.id}.summary`) ?? entry.summary,
    }),
    /** The words in each article by id, for the search. */
    async words(): Promise<Map<string, string>> {
      const { items } = await load<ArticleSearchFile>(fileOf(articles.searchFiles).url);
      return new Map(items.map((item) => [item.id, item.words]));
    },
    current: () => current,
    /** `isBack`: it was open before the address changed. It is not one more view, and the focus stays on the page. */
    async open(id: string, isBack = false): Promise<void> {
      const entry = articles.items.find((item) => item.id === id);
      if (entry) await show(entry, isBack);
    },
    leave(): void {
      current = undefined;
      body.replaceChildren();
    },
  };
}
