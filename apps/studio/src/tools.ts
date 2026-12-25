/** The buttons and words of picking, inside the bar. */
import { button, line } from './bar.js';
import { PICK } from './texts.js';

/** `browse` and `saved`: the page works as usual. In the others, it hears nothing. */
export type Mode = 'browse' | 'pick' | 'chosen' | 'saving' | 'saved';

export interface PickView {
  mode: Mode;
  /** The outlined element, in words. */
  element: string;
  /** Why the chosen element can or cannot be found again. */
  grade: string;
  canSave: boolean;
  /** The words of the page that the pick would publish. */
  textWarning: string;
  /** About the frame or the hidden parts of the element, or what became of a save. */
  note: string;
  barIsUp: boolean;
}

export type Action = 'pick' | 'previous' | 'next' | 'parent' | 'child' | 'choose' | 'cancel' | 'save' | 'moveBar';

export function createTools(root: ShadowRoot, container: HTMLElement, act: (action: Action) => void) {
  const hint = line('hint');
  const element = line('element', 'auto');
  const grade = line('grade');
  const personal = line('personal');
  // It can be long, and then it scrolls: also with the keyboard.
  personal.element.tabIndex = 0;
  personal.element.setAttribute('role', 'group');
  personal.element.setAttribute('aria-label', PICK.published);
  const note = line('note');
  const actions = document.createElement('div');
  actions.className = 'actions';
  const add = (action: Action, label: string) => {
    const made = button(label, () => act(action));
    actions.append(made);
    return made;
  };
  const save = add('save', PICK.save);
  const choose = add('choose', PICK.choose);
  const pick = add('pick', PICK.pickElement);
  const moves = [add('previous', PICK.previous), add('next', PICK.next), add('parent', PICK.parent), add('child', PICK.child)];
  const up = add('parent', PICK.up);
  const cancel = add('cancel', PICK.cancel);
  const move = add('moveBar', PICK.barUp);
  container.append(hint.element, element.element, grade.element, note.element, personal.element, actions);

  const write = ({ element: box, text }: ReturnType<typeof line>, words: string) => {
    box.hidden = !words;
    if (text.textContent !== words) text.textContent = words;
  };

  return {
    show({ mode, element: words, grade: why, canSave, textWarning, note: more, barIsUp }: PickView): void {
      const focused = root.activeElement;
      const picking = mode === 'pick';
      const chosen = mode === 'chosen' || mode === 'saving';
      write(hint, mode === 'browse' ? PICK.browse : picking ? PICK.pick : mode === 'chosen' && canSave ? PICK.keys : '');
      write(element, chosen ? PICK.chosen(words) : picking ? words : '');
      write(grade, chosen ? why : '');
      write(personal, chosen && canSave ? textWarning : '');
      write(note, more);
      pick.textContent = mode === 'saved' ? PICK.again : mode === 'chosen' ? PICK.again : PICK.pickElement;
      pick.hidden = picking || mode === 'saving';
      choose.hidden = !picking;
      for (const each of moves) each.hidden = !picking;
      up.hidden = mode !== 'chosen';
      save.hidden = !chosen || !canSave;
      save.textContent = mode === 'saving' ? PICK.saving : PICK.save;
      // Not `disabled`: it keeps the focus while saving, where a press does nothing, so that a key that is still held
      // presses nothing else.
      save.setAttribute('aria-disabled', String(mode === 'saving'));
      cancel.hidden = !picking && mode !== 'chosen';
      move.textContent = barIsUp ? PICK.barDown : PICK.barUp;
      // What had the focus may be gone: the main button of what comes next takes it.
      if (focused instanceof HTMLElement && (actions.contains(focused) || focused === personal.element) && focused.hidden) {
        [save, choose, pick, move].find((each) => !each.hidden)?.focus();
      }
    },
  };
}
