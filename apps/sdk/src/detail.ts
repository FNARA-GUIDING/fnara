import { button, el } from './dom.js';

/** What the panel shows in place of its sections: one article, or one update. */
export interface Detail {
  view: HTMLElement;
  body: HTMLElement;
  /** Id of what is open. */
  current(): string | undefined;
  /** `isBack`: it was open before the address changed. It is not one more view, and the focus stays on the page. */
  open(id: string, isBack: boolean): Promise<void>;
  leave(): void;
}

export function createView(label: string, back: () => void) {
  const view = el('div', 'view detail');
  view.hidden = true;
  const top = el('div', 'top');
  top.append(button('back', label, back));
  const body = el('div', 'body');
  view.append(top, body);
  return { view, body };
}

interface Options<T extends string | boolean> {
  label: string;
  /** `name`: what a screen reader says for a picture. */
  choices: { value: T; text: string; name?: string }[];
  /** What the person chose, by `key`. Kept while the page changes. */
  answers: Map<string, unknown>;
  key: string;
  /** Pressed again, it is taken back: `send` gets null. */
  canTakeBack?: boolean;
  words: { thanks: string; failed: string; again: string };
  safe<A extends unknown[]>(action: (...args: A) => void): (...args: A) => void;
  /** False: it did not arrive. */
  send(value: T | null): Promise<boolean>;
}

/** A question with buttons. An answer shows at once, and goes back when it did not arrive. */
export function createChoices<T extends string | boolean>({ label, choices, answers, key, canTakeBack, words, safe, send }: Options<T>): HTMLElement {
  const element = el('div', 'choices');
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', label);
  const said = el('span');
  said.setAttribute('role', 'status');
  /** Only the last press counts: an answer to an earlier one says nothing about it. */
  let presses = 0;
  /** What the server has, as far as this page knows. */
  let saved = answers.get(key) ?? null;

  const mark = (value: unknown) => {
    answers.set(key, value);
    buttons.forEach((one, i) => one.setAttribute('aria-pressed', `${choices[i]!.value === value}`));
  };

  function press(value: T): void {
    const before = answers.get(key) ?? null;
    if (before === value && !canTakeBack) return;
    const wanted = before === value ? null : value;
    const mine = ++presses;
    mark(wanted);
    said.textContent = wanted === null ? '' : words.thanks;
    void send(wanted).catch(() => false).then(safe((isSaved: boolean) => {
      if (isSaved) saved = wanted;
      if (isSaved || mine !== presses) return;
      mark(saved);
      said.textContent = `${words.failed} ${words.again}.`;
    }));
  }

  const buttons = choices.map(({ value, text, name }) => {
    const one = button('button secondary', text, safe(() => press(value)));
    if (name) one.setAttribute('aria-label', name);
    return one;
  });
  mark(saved);
  element.append(el('span', '', label), ...buttons, said);
  return element;
}
