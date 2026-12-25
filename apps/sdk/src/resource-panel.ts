import type { ArticleEntry, ButtonAction, ContactAction, ResourceCenterFlow, ResourceSection } from '@fnara/contracts';
import { addStyles } from '@fnara/ui-primitives';
import { isSafe, openPage } from './blocks.js';
import type { Detail } from './detail.js';
import { button, el } from './dom.js';
import { createBar, PROGRESS } from './finished-items.js';
import type { News } from './news.js';
import type { PlayerContext } from './players.js';
import { ARTICLE_CSS, ARTICLE_WORDS, createArticles } from './resource-articles.js';
import { checklistOf, sectionsOf } from './resource-sections.js';
import { createUpdates, UPDATE_CSS, UPDATE_WORDS } from './resource-updates.js';
import { createSearch } from './search.js';
import { createTexts } from './texts.js';

const WORDS = {
  en: { ...ARTICLE_WORDS.en, ...UPDATE_WORDS.en, progress: PROGRESS.en, newTab: 'opens in a new tab', search: 'Search', results: 'Results: {n}', nothing: 'Nothing found for “{text}”.', advice: 'Check the spelling, or try fewer or other words.', all: 'Show everything' },
  ar: { ...ARTICLE_WORDS.ar, ...UPDATE_WORDS.ar, progress: PROGRESS.ar, newTab: 'يفتح في علامة تبويب جديدة', search: 'بحث', results: 'النتائج: {n}', nothing: 'لا توجد نتائج لـ «{text}».', advice: 'تحقق من الإملاء، أو جرّب كلمات أقل أو أخرى.', all: 'عرض الكل' },
  fr: { ...ARTICLE_WORDS.fr, ...UPDATE_WORDS.fr, progress: PROGRESS.fr, newTab: 's’ouvre dans un nouvel onglet', search: 'Rechercher', results: 'Résultats : {n}', nothing: 'Aucun résultat pour « {text} ».', advice: 'Vérifiez l’orthographe, ou essayez moins de mots ou d’autres mots.', all: 'Tout afficher' },
};

const CSS = `
.card.panel{display:flex;flex-direction:column;width:380px;max-height:min(600px,100vh - var(--from,16px) - 70px);max-height:min(600px,100dvh - var(--from,16px) - 70px)}
.panel .head{display:grid;gap:4px;padding:18px 18px 0;padding-inline-end:46px}
.panel .head>h2[class]:first-child{padding:0}
.panel .body{flex:1;align-content:start}
.everything{display:grid;gap:18px}
.panel h3{margin:0 0 4px;font:inherit;font-weight:700;overflow-wrap:anywhere}
.panel a{text-decoration:none}
.panel a.item{color:inherit}
.panel .button{display:inline-block;margin-top:10px;padding:8px 16px;overflow-wrap:anywhere}
.panel :is(a,[tabindex]):focus-visible{outline:2px solid;outline-offset:-2px}
.panel .button:focus-visible{outline-offset:2px}
.panel[hidden],.panel [hidden]{display:none!important}
.view{display:flex;flex-direction:column;flex:1;min-height:0}
/* As wide as the lines below it: only the title has to leave room for the close button. */
input{width:calc(100% + 28px);min-height:38px;margin-top:8px;padding:6px 12px;font:inherit;color:inherit;background:none;border:1px solid rgba(30,26,53,.6);border-radius:calc(var(--fnara-radius)*.6)}
input::placeholder{color:inherit;opacity:.8}
input:focus-visible{outline:2px solid;outline-offset:1px}
.tabs{display:flex;flex-wrap:wrap;gap:4px;padding:12px 18px 0}
.tabs button{min-height:32px;padding:4px 10px;border-radius:16px;overflow-wrap:anywhere}
.tabs [aria-selected=false]:hover{background:rgba(30,26,53,.07)}
.tabs [aria-selected=true]{font-weight:600;color:var(--on-accent);background:var(--fnara-color-accent)}
.panel .item .bar{display:block;margin-top:8px}
.panel .item>span{flex:1}
/* On a phone it is the whole screen, and the browser keeps the page behind it out of reach. */
.corner>.panel:modal{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;border-radius:0}
${ARTICLE_CSS}${UPDATE_CSS}`;

/** The search waits this long for the next letter. */
const TYPING_MS = 120;
const MAX_RESULTS = 20;

const IS_SMALL = '(max-width:600px),(max-height:440px)';

/** Where the person was. Kept when the address changes and the panel is made again. */
export interface PanelState {
  tab: string;
  text: string;
  /** The article or update that was open. */
  detail?: { kind: 'article' | 'update'; id: string } | undefined;
  scrollTop: number;
  /** What the person said about articles and updates. */
  answers: Map<string, unknown>;
}

interface Options {
  flow: ResourceCenterFlow;
  context: PlayerContext;
  safe<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void;
  close(takesFocus: boolean): void;
  news: News;
  /** The list of updates was on view. */
  newsSeen(): void;
  /** Go on from here. */
  state?: PanelState | undefined;
}

export type Panel = ReturnType<typeof createPanel>;

/** What the button of the resource center opens. */
export function createPanel({ flow, context, safe, close, news, newsSeen, state }: Options) {
  const { content } = flow;
  const texts = createTexts(context.release, flow, WORDS);
  const { words, write } = texts;
  const sections = sectionsOf(context.release, flow);
  const hasTabs = content.tabs && sections.length > 1;
  const updates: (() => void)[] = [];
  const idOf = (kind: string, id: string) => `${flow.id}-${kind}-${id}`;

  const panel = el('dialog', 'card panel');
  panel.id = idOf('panel', 'main');
  panel.tabIndex = -1;
  panel.hidden = true;
  const title = write(el('h2'), 'title', content.title);
  title.id = idOf('title', 'main');
  panel.setAttribute('aria-labelledby', title.id);
  const head = el('div', 'head');
  head.append(title);
  if (content.subtitle) head.append(write(el('p'), 'subtitle', content.subtitle));
  const body = el('div', 'body');
  const closeButton = button('close', '', safe(() => close(true)));
  closeButton.setAttribute('aria-label', words.close);

  /** `itemId` is left out for the contact button and the checklist. */
  const clicked = ({ id }: ResourceSection, itemId?: string) =>
    context.emit({ type: 'resource_clicked', sectionId: id, ...(itemId !== undefined && { itemId }) });

  function start(flowId: string): void {
    // The guide takes the focus, or gives it back to the page.
    close(true);
    context.startFlow(flowId);
  }

  /** A link and not a button: people open those in a new tab themselves, or copy the address. */
  function link(className: string, url: string, newTab: boolean, onClick: () => void): HTMLAnchorElement {
    const element = el('a', className);
    if (isSafe(url)) element.href = url;
    if (newTab) Object.assign(element, { target: '_blank', rel: 'noopener' });
    element.onclick = safe(onClick);
    return element;
  }

  function labels(path: string, item: { title: string; text?: string }): HTMLElement {
    const label = el('span');
    label.append(write(el('b'), `${path}.title`, item.title));
    if (item.text) label.append(write(el('small'), `${path}.text`, item.text));
    return label;
  }

  const answers = state?.answers ?? new Map<string, unknown>();
  function act(action: ButtonAction): void {
    if (action.type === 'open_page') openPage(action);
    else if (action.type === 'start_flow') start(action.flowId);
    else leaveDetail();
  }
  const shared = { context, texts, safe, answers, back: leaveDetail, act };
  const articles = createArticles(shared);
  const productUpdates = createUpdates({ ...shared, news });
  const details = { article: articles, update: productUpdates };
  /** Is on view in place of the sections. */
  let detail: Detail | undefined;
  const main = el('div', 'view');
  /** What was pressed to open the detail, and how far the list was. */
  let cameFrom: { element: Element | null; scrollTop: number } | undefined;

  function openDetail(kind: keyof typeof details, id: string, restore?: PanelState): void {
    detail = details[kind];
    const { view, body: inside } = detail;
    cameFrom = { element: (panel.getRootNode() as ShadowRoot).activeElement, scrollTop: body.scrollTop };
    main.hidden = true;
    view.hidden = false;
    void detail.open(id, !!restore).then(safe(() => {
      if (restore) inside.scrollTop = restore.scrollTop;
      settle();
    }));
  }

  function leaveDetail(): void {
    if (!detail) return;
    detail.leave();
    detail.view.hidden = true;
    detail = undefined;
    main.hidden = false;
    body.scrollTop = cameFrom?.scrollTop ?? 0;
    const { element } = cameFrom ?? {};
    (element instanceof HTMLElement && main.contains(element) ? element : panel).focus({ preventScroll: true });
    settle();
  }

  function listOf(lines: HTMLElement[]): HTMLElement {
    const list = el('ul');
    for (const line of lines) {
      const row = el('li');
      row.append(line);
      list.append(row);
    }
    return list;
  }

  function guide(section: ResourceSection, item: { id: string; flowId: string; title: string; text?: string }): HTMLElement {
    const line = button('item', '', safe(() => {
      clicked(section, item.id);
      start(item.flowId);
    }));
    line.append(labels(`sections.${section.id}.items.${item.id}`, item));
    return line;
  }

  function contact(section: ResourceSection, action: ContactAction): HTMLElement {
    const className = 'button primary';
    if (action.type === 'email') return link(className, `mailto:${action.address}`, false, () => clicked(section));
    if (action.type === 'link') return link(className, action.url, true, () => clicked(section));
    return button(className, '', safe(() => {
      clicked(section);
      // The chat of the customer opens now, often in this corner.
      close(true);
      // From the document, so that a listener there and one on the window both hear it.
      document.dispatchEvent(new CustomEvent(action.name, { bubbles: true }));
    }));
  }

  function fill(section: ResourceSection, path: string): (HTMLElement | undefined)[] {
    switch (section.type) {
      case 'flows':
        return [
          listOf(section.items.map((item) => guide(section, item))),
        ];
      case 'links':
        return [
          listOf(section.items.map((item) => {
            const line = link('item', item.url, item.newTab, () => clicked(section, item.id));
            line.append(labels(`${path}.items.${item.id}`, item));
            if (item.newTab) line.append(el('span', 'status', words.newTab));
            return line;
          })),
        ];
      case 'checklist': {
        const list = checklistOf(context.release, section.flowId)!;
        const line = button('item', '', safe(() => {
          clicked(section);
          start(list.id);
        }));
        const label = el('span');
        const name = createTexts(context.release, list, WORDS).write(el('b'), 'title', list.content.title);
        const said = el('small');
        const { items } = list.content;
        const { bar, show } = createBar(name.textContent!, words.progress, items.length);
        // The same is there in words. A button cannot hold a progress bar for a screen reader.
        bar.setAttribute('aria-hidden', 'true');
        updates.push(() => {
          const done = context.doneItems(list.id);
          said.textContent = show(items.filter(({ id }) => done.includes(id)).length);
        });
        label.append(name, said, bar);
        line.append(label);
        return [line];
      }
      case 'contact': {
        const action = contact(section, section.action);
        // Written in a part of its own, so that its language does not count for what comes after it.
        action.append(write(el('span'), `${path}.buttonLabel`, section.buttonLabel));
        if (section.action.type === 'link') action.append(el('span', 'status', words.newTab));
        return [section.text ? write(el('p'), `${path}.text`, section.text) : undefined, action];
      }
      case 'articles':
        return articles.list((id) => openDetail('article', id));
      case 'updates':
        updates.push(productUpdates.mark);
        return [
          listOf(productUpdates.lines((id) => {
            clicked(section, id);
            openDetail('update', id);
          })),
        ];
      default:
        return [];
    }
  }

  const tabs = el('div', 'tabs');
  const parts = sections.map((section) => {
    const path = `sections.${section.id}`;
    const part = el('section');
    part.id = idOf('part', section.id);
    const inside = fill(section, path).filter((element) => !!element);
    const name = write(hasTabs ? button('', '', safe(() => select(section.id))) : el('h3'), `${path}.title`, section.title);
    name.id = idOf('name', section.id);
    part.setAttribute('aria-labelledby', name.id);
    if (hasTabs) {
      name.setAttribute('role', 'tab');
      name.setAttribute('aria-controls', part.id);
      part.setAttribute('role', 'tabpanel');
      tabs.append(name);
    } else {
      part.append(name);
    }
    part.append(...inside);
    return { id: section.id, type: section.type, name, part };
  });
  let current = parts.find(({ id }) => id === state?.tab)?.id ?? parts[0]!.id;

  /** Tells when the updates are on view. */
  function look(): void {
    if (!panel.hidden && parts.some(({ id, type }) => type === 'updates' && (!hasTabs || id === current))) newsSeen();
  }

  function select(id: string): void {
    current = id;
    for (const { id: other, name, part } of parts) {
      name.setAttribute('aria-selected', `${other === id}`);
      // One stop for the Tab key. The arrows go from tab to tab.
      name.tabIndex = other === id ? 0 : -1;
      part.hidden = other !== id;
    }
    body.scrollTop = 0;
    look();
  }

  if (hasTabs) {
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-labelledby', title.id);
    tabs.onkeydown = safe((event: KeyboardEvent) => {
      const at = parts.findIndex(({ id }) => id === current);
      const forward = getComputedStyle(tabs).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
      const backward = forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
      const to = { [forward]: at + 1, [backward]: at - 1, Home: 0, End: -1 }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      const next = parts.at(to % parts.length)!;
      select(next.id);
      next.name.focus();
    });
    select(current);
  }
  const everything = el('div');
  everything.className = 'everything';
  everything.append(...parts.map(({ part }) => part));
  const results = el('div', 'everything');
  results.hidden = true;
  const said = el('span', 'status');
  said.setAttribute('role', 'status');
  body.append(everything, results);
  main.append(head, ...(hasTabs ? [tabs] : []), body);
  panel.append(closeButton, said, main, articles.view, productUpdates.view);

  type Found = { entry: ArticleEntry } | { section: ResourceSection; item: { id: string; flowId: string; title: string; text?: string } };
  const input = el('input');
  /** Known at once: the titles. The words inside the articles come from a file, when someone searches. */
  let search: ((text: string) => Found[]) | undefined;
  let isComplete = false;
  let typing: ReturnType<typeof setTimeout> | undefined;

  function prepare(inside?: Map<string, string>): void {
    const { translate } = texts.reader;
    search = createSearch<Found>([
      ...(hasArticles ? context.release.articles.items : []).map((entry) => ({ item: { entry }, ...articles.textsOf(entry), words: inside?.get(entry.id) })),
      ...sections.flatMap((section) =>
        section.type !== 'flows' ? [] : section.items.map((item) => {
          const path = `flows.${flow.id}.content.sections.${section.id}.items.${item.id}`;
          return { item: { section, item }, title: translate(`${path}.title`) ?? item.title, summary: translate(`${path}.text`) ?? item.text };
        }),
      ),
    ]);
  }

  function showResults(): void {
    const text = input.value.trim();
    everything.hidden = !!text;
    tabs.hidden = !!text;
    results.hidden = !text;
    if (!text) return void (said.textContent = '');
    if (!search) prepare();
    if (hasArticles && !isComplete) {
      isComplete = true;
      // Without the file, the titles still work. The next letter asks for it again.
      articles.words().then(safe((inside: Map<string, string>) => {
        prepare(inside);
        showResults();
      }), () => (isComplete = false));
    }
    const found = search!(text).slice(0, MAX_RESULTS);
    if (found.length) {
      said.textContent = words.results.replace('{n}', `${found.length}`);
      results.replaceChildren(listOf(found.map((one) => ('entry' in one ? articles.line(one.entry, (id) => openDetail('article', id)) : guide(one.section, one.item)))));
    } else {
      // A function: the text may have a `$` in it.
      const nothing = el('p', '', words.nothing.replace('{text}', () => text));
      said.textContent = nothing.textContent;
      const row = el('div', 'row');
      row.append(button('button secondary', words.all, safe(clear)));
      const help = sections.find((section) => section.type === 'contact');
      results.replaceChildren(nothing, el('p', '', words.advice), row);
      if (help) {
        const part = el('section');
        part.append(write(el('h3'), `sections.${help.id}.title`, help.title), ...fill(help, `sections.${help.id}`).filter((element) => !!element));
        results.append(part);
      }
    }
    body.scrollTop = 0;
    settle();
  }

  function clear(): void {
    input.value = '';
    showResults();
    input.focus({ preventScroll: true });
  }

  const hasArticles = sections.some(({ type }) => type === 'articles');
  if (content.search && (hasArticles || sections.some(({ type }) => type === 'flows'))) {
    input.type = 'search';
    input.autocomplete = 'off';
    input.placeholder = words.search;
    input.setAttribute('aria-label', words.search);
    input.value = state?.text ?? '';
    input.oninput = () => {
      clearTimeout(typing);
      typing = setTimeout(safe(showResults), TYPING_MS);
    };
    input.onkeydown = safe((event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || !input.value) return;
      event.preventDefault();
      event.stopPropagation();
      clear();
    });
    head.append(input);
  }

  panel.addEventListener('keydown', safe((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    // One key, one thing: a dialog of the site stays open.
    event.preventDefault();
    close(true);
  }));
  // The browser closes it by itself, for example with the back button of a phone.
  panel.addEventListener('cancel', (event) => {
    // Back leaves the article or update first.
    if (event.target !== panel || !detail) return;
    event.preventDefault();
    safe(leaveDetail)();
  });
  panel.addEventListener('close', safe(() => {
    if (!panel.open) close(true);
  }));

  const isModal = () => !!panel.showModal && panel.matches(':modal');
  const isOpen = () => !panel.hidden;
  const update = () => updates.forEach((run) => run());

  /** The keyboard can scroll it only when it can have the focus. */
  function settle(): void {
    const seen = detail?.body ?? body;
    if (seen.scrollHeight > seen.clientHeight) seen.tabIndex = 0;
    else seen.removeAttribute('tabindex');
  }

  return {
    element: panel,
    isOpen,
    isModal,
    update,
    state(): PanelState {
      const id = detail?.current();
      const kind = detail === productUpdates ? 'update' : 'article';
      return { tab: current, text: input.value, detail: id === undefined ? undefined : { kind, id }, scrollTop: detail?.body.scrollTop ?? 0, answers };
    },
    open(takesFocus: boolean): void {
      addStyles(panel.getRootNode() as ShadowRoot, CSS);
      update();
      panel.hidden = false;
      if (panel.showModal && matchMedia(IS_SMALL).matches) panel.showModal();
      else panel.setAttribute('open', '');
      if (takesFocus) panel.focus({ preventScroll: true });
      look();
      if (!state) return;
      if (state.text) showResults();
      if (state.detail) openDetail(state.detail.kind, state.detail.id, state);
      state = undefined;
    },
    close(): void {
      panel.hidden = true;
      if (isModal()) panel.close();
      else panel.removeAttribute('open');
    },
    settle,
  };
}
