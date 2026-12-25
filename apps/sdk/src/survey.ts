import type { Release, SurveyAnswer, SurveyFlow, SurveyQuestion } from '@fnara/contracts';
import { addStyles } from '@fnara/ui-primitives';
import { button, el } from './dom.js';
import { createReader } from './language.js';
import { createLayer, isTaken, mountLayer, removeLayer } from './layer.js';
import type { Player } from './players.js';

/** The server takes no more. */
const MAX_TEXT = 2000;
/** How often it looks whether the site left it on the page. */
const LOOK_EVERY_MS = 300;
/** A site that takes it away this often does not want it. */
const MAX_RETURNS = 10;
/** A screen reader says only what changes after it was there. */
const SAY_AFTER_MS = 100;

interface Words {
  next: string;
  send: string;
  needed: string;
  count: string;
}

/** Here and not with the other words, so that the core stays small. */
const WORDS: { [code: string]: Words } = {
  en: { next: 'Next', send: 'Send', needed: 'Please answer this question.', count: 'Question {n} of {total}' },
  ar: { next: 'التالي', send: 'إرسال', needed: 'يرجى الإجابة عن هذا السؤال.', count: 'السؤال {n} من {total}' },
  fr: { next: 'Suivant', send: 'Envoyer', needed: 'Veuillez répondre à cette question.', count: 'Question {n} sur {total}' },
};

const CSS = `
.card.survey{inset:auto;bottom:16px;inset-inline-end:16px;width:400px;max-width:calc(100vw - 32px)}
.survey .body{max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px)}
form,fieldset{display:grid;gap:12px;min-width:0;margin:0;padding:0;border:0}
.title{display:block;padding:0;padding-inline-end:28px;font-size:17px;line-height:23px;font-weight:700;white-space:pre-line;overflow-wrap:anywhere}
/* A line in the main language may run against the layer, and then the close button is at its start. */
[dir=rtl] .survey .title[dir=ltr],[dir=ltr] .survey .title[dir=rtl]{padding-inline:28px}
legend{margin-bottom:12px}
.scale{display:grid;grid-template-columns:repeat(var(--points),1fr);gap:3px}
.scale label,.choice{position:relative;display:flex;align-items:center;border-radius:calc(var(--fnara-radius)*.5);box-shadow:inset 0 0 0 1px rgba(30,26,53,.6);cursor:pointer}
.scale label{justify-content:center;min-height:40px;font-weight:600}
.scale input{position:absolute;inset:0;width:100%;height:100%;margin:0;appearance:none;border-radius:inherit;cursor:pointer}
.scale .on{color:var(--on-accent);background:var(--fnara-color-accent);box-shadow:none}
.scale label:hover:not(.on),.choice:hover{box-shadow:inset 0 0 0 2px var(--fnara-color-fg)}
.ends{display:flex;justify-content:space-between;gap:16px;font-size:13px;line-height:18px}
.ends span{overflow-wrap:anywhere}
.ends span+span{text-align:end}
.choices{display:grid;gap:6px}
.choice{gap:10px;min-height:40px;padding:8px 12px;overflow-wrap:anywhere}
.choice input{flex:none;width:18px;height:18px;margin:0;accent-color:var(--fnara-color-accent)}
.choice.on{box-shadow:inset 0 0 0 2px var(--fnara-color-accent)}
.choice span{min-width:0}
textarea{width:100%;min-height:88px;padding:8px 10px;font:inherit;color:inherit;background:var(--fnara-color-bg);border:1px solid rgba(30,26,53,.6);border-radius:calc(var(--fnara-radius)*.5);resize:vertical}
input:focus-visible,textarea:focus-visible{outline:2px solid var(--fnara-color-fg);outline-offset:2px;z-index:1}
.error{color:#b91c1c;font-weight:600;opacity:1}
.error:empty{margin-top:-12px}
.count{margin-inline-end:auto;font-size:13px}
@media (max-width:360px){.scale{grid-template-columns:repeat(min(var(--points),6),1fr)}}
`;

/** Only one survey is on the page. This makes room for another. */
let closeOpenSurvey: (() => void) | undefined;

const isField = (element: Element | null) => !!element?.matches('input,textarea,select,[contenteditable],iframe');

/** The texts of a survey, in the language of the reader. */
function createTexts(release: Release, flow: SurveyFlow) {
  const reader = createReader(release);
  const { main, language, translate } = reader;
  const words = WORDS[language.code.toLowerCase().split('-')[0]!] ?? WORDS.en!;
  return {
    language,
    words: { ...reader.words, ...words },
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
type Texts = ReturnType<typeof createTexts>;

interface Field {
  element: HTMLElement;
  /** Undefined: nothing was answered. */
  read(): SurveyAnswer | undefined;
}

/** Real radio buttons and checkboxes: the browser and the screen reader know how those work. */
function makeField(question: SurveyQuestion, { write }: Texts): Field {
  const path = `questions.${question.id}`;
  const title = (tag: 'legend' | 'label') => write(el(tag, 'title'), `${path}.title`, question.title);
  const hint = question.text ? write(el('p'), `${path}.text`, question.text) : undefined;
  if (hint) hint.id = 'hint';

  if (question.type === 'text') {
    const box = el('fieldset');
    const label = title('label') as HTMLLabelElement;
    const area = el('textarea');
    area.id = label.htmlFor = 'answer';
    area.maxLength = MAX_TEXT;
    area.required = question.required;
    // `required` alone would let the browser show its own message, see `noValidate`.
    if (hint) area.setAttribute('aria-describedby', hint.id);
    box.append(label, ...(hint ? [hint] : []), area);
    return { element: box, read: () => area.value.trim() || undefined };
  }

  const box = el('fieldset');
  if (hint) box.setAttribute('aria-describedby', hint.id);
  box.append(title('legend'), ...(hint ? [hint] : []));
  const isMany = question.type === 'multiple_choice';
  const inputs: HTMLInputElement[] = [];
  const option = (className: string, value: string) => {
    const label = el('label', className);
    const input = el('input');
    input.type = isMany ? 'checkbox' : 'radio';
    input.name = 'answer';
    input.value = value;
    // A group of checkboxes cannot be required: that would ask for each of them.
    if (!isMany) input.required = question.required;
    label.append(input);
    inputs.push(input);
    return { label, input };
  };
  // Not `:has(:checked)`: older browsers would show no choice at all.
  box.addEventListener('change', () => {
    for (const input of inputs) input.parentElement!.classList.toggle('on', input.checked);
  });

  if (question.type === 'nps' || question.type === 'rating') {
    const [from, to] = question.type === 'nps' ? [0, 10] : [1, question.points];
    const scale = el('div', 'scale');
    scale.style.setProperty('--points', `${to - from + 1}`);
    const low = question.lowLabel ? write(el('span'), `${path}.lowLabel`, question.lowLabel) : el('span');
    const high = question.highLabel ? write(el('span'), `${path}.highLabel`, question.highLabel) : el('span');
    for (let value = from; value <= to; value++) {
      const { label, input } = option('', `${value}`);
      label.append(`${value}`);
      const end = value === from ? low.textContent : value === to ? high.textContent : '';
      if (end) input.setAttribute('aria-label', `${value}, ${end}`);
      scale.append(label);
    }
    box.append(scale);
    if (question.lowLabel || question.highLabel) {
      const ends = el('div', 'ends');
      // The first and the last number say it.
      ends.setAttribute('aria-hidden', 'true');
      ends.append(low, high);
      box.append(ends);
    }
    return {
      element: box,
      read() {
        const checked = inputs.find((input) => input.checked);
        return checked && +checked.value;
      },
    };
  }

  const choices = el('div', 'choices');
  for (const { id, label: text } of question.options) {
    const { label } = option('choice', id);
    label.append(write(el('span'), `${path}.options.${id}.label`, text));
    choices.append(label);
  }
  box.append(choices);
  return {
    element: box,
    read() {
      const ids = inputs.filter((input) => input.checked).map((input) => input.value);
      return isMany ? (ids.length ? ids : undefined) : ids[0];
    },
  };
}

export const playSurvey: Player<SurveyFlow> = (flow, context) => {
  if (!context.asked && (closeOpenSurvey || isTaken())) return undefined;
  closeOpenSurvey?.();

  const { questions, thankYou } = flow.content;
  const texts = createTexts(context.release, flow);
  const { words, write } = texts;
  const layer = createLayer(context.release.theme, texts.language);
  layer.classList.add('solo');
  const life = new AbortController();
  const { signal } = life;
  const focusBefore = document.activeElement as HTMLElement | null;
  let index = 0;
  let shown = false;
  let isDone = false;
  let returns = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  const card = el('dialog', 'card survey');
  card.setAttribute('open', '');
  card.tabIndex = -1;
  const body = el('div', 'body');
  const status = el('div', 'status');
  status.setAttribute('role', 'status');

  const root = () => layer.getRootNode() as Partial<ShadowRoot>;

  function remove(): void {
    if (signal.aborted) return;
    life.abort();
    clearInterval(timer);
    const hadFocus = !!root().activeElement;
    removeLayer(layer);
    if (closeOpenSurvey === replace) closeOpenSurvey = undefined;
    // Unless the person already went on to something else.
    if (hadFocus && document.activeElement === document.body) focusBefore?.focus?.({ preventScroll: true });
  }

  function end(): void {
    if (signal.aborted) return;
    remove();
    if (!isDone) {
      context.emit({ type: 'guide_dismissed' });
      context.saveSteps([], false);
    }
    context.ended();
  }
  const replace = end;

  /** An error in here must not leave anything on the page. */
  const safe =
    <A extends unknown[]>(action: (...args: A) => void) =>
    (...args: A) => {
      if (signal.aborted) return;
      try {
        action(...args);
      } catch {
        remove();
        context.ended();
      }
    };

  /** What was answered so far, and the question that is open now. */
  const save = () => context.saveSteps(questions.slice(0, index + 1).map(({ id }) => id), true);

  function ask(): void {
    const question = questions[index]!;
    const field = makeField(question, texts);
    const form = el('form');
    form.noValidate = true;
    const error = el('p', 'error');
    error.setAttribute('role', 'alert');
    const row = el('div', 'row');
    if (questions.length > 1) {
      const count = el('span', 'count', `${index + 1} / ${questions.length}`);
      count.setAttribute('role', 'img');
      count.setAttribute('aria-label', countOf());
      row.append(count);
    }
    const isLast = index + 1 === questions.length;
    const next = button('button primary', isLast ? words.send : words.next, () => {});
    next.type = 'submit';
    row.append(next);
    form.append(field.element, error, row);
    form.addEventListener('submit', safe((event: Event) => {
      event.preventDefault();
      const answer = field.read();
      if (answer === undefined && question.required) {
        error.textContent = words.needed;
        form.querySelector<HTMLElement>('input,textarea')!.focus();
        return;
      }
      if (answer !== undefined) context.emit({ type: 'survey_answered', questionId: question.id, answer });
      index++;
      if (isLast) return thank();
      save();
      ask();
      card.focus({ preventScroll: true });
    }));
    form.addEventListener('change', () => (error.textContent = ''));
    body.replaceChildren(form);
    body.scrollTop = 0;
    card.setAttribute('aria-label', field.element.querySelector('.title')!.textContent!);
  }
  const countOf = () => words.count.replace('{n}', `${index + 1}`).replace('{total}', `${questions.length}`);

  function thank(): void {
    isDone = true;
    context.emit({ type: 'guide_completed' });
    context.saveSteps([], false);
    const text = write(el('p'), 'thankYou', thankYou);
    body.replaceChildren(text);
    card.setAttribute('aria-label', text.textContent!);
    card.focus({ preventScroll: true });
  }

  function show(): void {
    const into = context.root();
    // A tour can leave it in a dialog of the site.
    if (into.host.parentNode !== document.body && !into.querySelector('.card')) {
      into.host.removeAttribute('popover');
      document.body.append(into.host);
    }
    mountLayer(into, layer);
    // After the shared styles, which these change.
    addStyles(into, CSS);
  }

  const close = button('close', '', safe(end));
  close.setAttribute('aria-label', words.close);
  card.append(body, close);
  layer.append(status, card);
  // The browser closes a dialog by itself, for example with the back button of a phone.
  card.addEventListener('close', safe(end));
  // The site sees a key press on its page, not in a field: a letter could start one of its shortcuts.
  for (const type of ['keydown', 'keypress', 'keyup']) card.addEventListener(type, (event) => event.stopPropagation());
  card.addEventListener('keydown', safe((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    end();
  }));
  // Not for the site: many a menu or dialog closes on a click outside of it.
  for (const type of ['pointerdown', 'mousedown', 'click']) card.addEventListener(type, (event) => event.stopPropagation());

  closeOpenSurvey = replace;
  safe(() => {
    const at = questions.findIndex(({ id }) => id === context.steps[context.steps.length - 1]);
    const isResumed = at >= 0;
    index = Math.max(0, at);
    ask();
    show();
    // Whoever types goes on typing. A screen reader says that there is a question.
    if (isField(focusBefore)) setTimeout(() => (status.textContent = `${countOf()}. ${card.getAttribute('aria-label')}`), SAY_AFTER_MS);
    else card.focus({ preventScroll: true });
    if (!isResumed) context.emit({ type: 'guide_shown' });
    shown = true;
    save();
    timer = setInterval(safe(() => {
      if (!layer.isConnected) {
        if (++returns > MAX_RETURNS) return end();
        return show();
      }
      // Someone asked for a tour or a message meanwhile.
      if ([...root().querySelectorAll!('.solo')].pop() !== layer) end();
    }), LOOK_EVERY_MS);
  })();
  if (!shown) return undefined;

  return { stop: remove };
};
