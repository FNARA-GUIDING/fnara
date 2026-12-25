import type { ContactAction, ResourceCenterFlow, ResourceSection } from '@fnara/contracts';
import { addStyles } from '@fnara/ui-primitives';
import { isSafe } from './blocks.js';
import { button, el } from './dom.js';
import { createBar, PROGRESS } from './finished-items.js';
import type { PlayerContext } from './players.js';
import { checklistOf, sectionsOf } from './resource-sections.js';
import { createTexts } from './texts.js';

const WORDS = {
  en: { progress: PROGRESS.en, newTab: 'opens in a new tab' },
  ar: { progress: PROGRESS.ar, newTab: 'يفتح في علامة تبويب جديدة' },
  fr: { progress: PROGRESS.fr, newTab: 's’ouvre dans un nouvel onglet' },
};

const CSS = `
.card.panel{display:flex;flex-direction:column;width:380px;max-height:min(600px,100vh - var(--from,16px) - 70px);max-height:min(600px,100dvh - var(--from,16px) - 70px)}
.panel .head{display:grid;gap:4px;padding:18px 18px 0;padding-inline-end:46px}
.panel .head>h2[class]:first-child{padding:0}
.panel .body{flex:1;align-content:start;gap:18px}
.panel h3{margin:0 0 4px;font:inherit;font-weight:700;overflow-wrap:anywhere}
.panel a{text-decoration:none}
.panel a.item{color:inherit}
.panel .button{display:inline-block;margin-top:10px;padding:8px 16px;overflow-wrap:anywhere}
.panel :is(a,[tabindex]):focus-visible{outline:2px solid;outline-offset:-2px}
.panel .button:focus-visible{outline-offset:2px}
.panel[hidden],.panel section[hidden]{display:none}
.tabs{display:flex;flex-wrap:wrap;gap:4px;padding:12px 18px 0}
.tabs button{min-height:32px;padding:4px 10px;border-radius:16px;overflow-wrap:anywhere}
.tabs [aria-selected=false]:hover{background:rgba(30,26,53,.07)}
.tabs [aria-selected=true]{font-weight:600;color:var(--on-accent);background:var(--fnara-color-accent)}
.panel .item .bar{display:block;margin-top:8px}
.panel .item>span{flex:1}
/* On a phone it is the whole screen, and the browser keeps the page behind it out of reach. */
.corner>.panel:modal{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;border-radius:0}
`;

const IS_SMALL = '(max-width:600px),(max-height:440px)';

interface Options {
  flow: ResourceCenterFlow;
  context: PlayerContext;
  safe<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void;
  close(takesFocus: boolean): void;
  /** Id of the section to begin with. */
  tab?: string | undefined;
}

export type Panel = ReturnType<typeof createPanel>;

/** What the button of the resource center opens. */
export function createPanel({ flow, context, safe, close, tab: firstTab }: Options) {
  const { content } = flow;
  const { words, write } = createTexts(context.release, flow, WORDS);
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

  function listOf(lines: HTMLElement[]): HTMLElement {
    const list = el('ul');
    for (const line of lines) {
      const row = el('li');
      row.append(line);
      list.append(row);
    }
    return list;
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
          listOf(section.items.map((item) => {
            const line = button('item', '', safe(() => {
              clicked(section, item.id);
              start(item.flowId);
            }));
            line.append(labels(`${path}.items.${item.id}`, item));
            return line;
          })),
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
    return { id: section.id, name, part };
  });
  let current = parts.find(({ id }) => id === firstTab)?.id ?? parts[0]!.id;

  function select(id: string): void {
    current = id;
    for (const { id: other, name, part } of parts) {
      name.setAttribute('aria-selected', `${other === id}`);
      // One stop for the Tab key. The arrows go from tab to tab.
      name.tabIndex = other === id ? 0 : -1;
      part.hidden = other !== id;
    }
    body.scrollTop = 0;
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
  body.append(...parts.map(({ part }) => part));
  panel.append(closeButton, head, ...(hasTabs ? [tabs] : []), body);

  panel.addEventListener('keydown', safe((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    // One key, one thing: a dialog of the site stays open.
    event.preventDefault();
    close(true);
  }));
  // The browser closes it by itself, for example with the back button of a phone.
  panel.addEventListener('close', safe(() => {
    if (!panel.open) close(true);
  }));

  const isModal = () => !!panel.showModal && panel.matches(':modal');
  const isOpen = () => !panel.hidden;
  const update = () => updates.forEach((run) => run());

  return {
    element: panel,
    isOpen,
    isModal,
    update,
    /** Id of the section on view. */
    tab: () => current,
    open(takesFocus: boolean): void {
      addStyles(panel.getRootNode() as ShadowRoot, CSS);
      update();
      panel.hidden = false;
      if (panel.showModal && matchMedia(IS_SMALL).matches) panel.showModal();
      else panel.setAttribute('open', '');
      if (takesFocus) panel.focus({ preventScroll: true });
    },
    close(): void {
      panel.hidden = true;
      if (isModal()) panel.close();
      else panel.removeAttribute('open');
    },
    /** The keyboard can scroll it only when it can have the focus. */
    settle(): void {
      if (body.scrollHeight > body.clientHeight) body.tabIndex = 0;
      else body.removeAttribute('tabindex');
    },
  };
}
