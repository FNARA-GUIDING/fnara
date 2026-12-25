import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input, model } from '@angular/core';
import type { ElementTarget, Selector } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { targetName } from './target-name';

/** Those that are written in one field. `role` takes two, and comes from picking the element on the page. */
const FIND_BY: { kind: Exclude<Selector['kind'], 'role'>; label: string; example: string }[] = [
  { kind: 'css', label: 'CSS selector', example: '#new-trip' },
  { kind: 'text', label: 'Text', example: 'New trip' },
  { kind: 'testid', label: 'data-testid', example: 'new-trip' },
];

/** An element that is wanted and not chosen yet. */
export const noElement = (): ElementTarget => ({ selectors: [], grade: 'missing' });

const isSelector = (css: string) => {
  try {
    document.createDocumentFragment().querySelector(css);
    return true;
  } catch {
    return false;
  }
};

/** An element of the customer's site, written by hand. One that was picked on the page is only shown. */
@Component({
  selector: 'app-element-input',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, InputTextModule],
  templateUrl: './element-input.html',
  host: { class: 'grid gap-4' },
})
export class ElementInput {
  /** A model, so that the next event builds on this one also when the page was not drawn in between. */
  readonly target = model.required<ElementTarget>();
  /** What the element is called, and the question how to find it. Two on a page need their own words and ids. */
  readonly label = input('Element');
  readonly findLabel = input('Find the element by');
  /** On the button that lets go of a picked element. "Choose" reads as picking where a button that picks is beside it. */
  readonly forgetLabel = input('Choose another element');
  /** For the ids of the fields. */
  readonly name = input.required<string>();

  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  protected readonly findBy = FIND_BY;
  /** An element that was picked on the page has several selectors: it is shown, not taken apart. */
  protected readonly picked = computed(() => {
    const { selectors } = this.target();
    return selectors.length > 1 || selectors[0]?.kind === 'role' ? targetName(this.target()) : undefined;
  });
  protected readonly selector = computed(() => {
    const { kind, value } = this.target().selectors[0] ?? { kind: 'css', value: '' };
    return { kind, value, example: FIND_BY.find((entry) => entry.kind === kind)?.example, wrong: kind === 'css' && value.trim() !== '' && !isSelector(value) };
  });

  protected find(kind: Selector['kind'], value: string): void {
    // Nobody looked at the page, so we cannot promise more.
    this.target.set({ selectors: [{ kind, value } as Selector], grade: 'fragile' });
  }

  /** The kind as it is now: the one on the page can be a moment old. */
  protected write(value: string): void {
    this.find(this.selector().kind, value);
  }

  protected forget(): void {
    this.target.set(noElement());
    // The pressed button is gone. The focus goes on to where the other element is written.
    afterNextRender(() => this.host.querySelector('input')?.focus(), { injector: this.injector });
  }
}
