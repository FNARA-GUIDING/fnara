import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, inject, model } from '@angular/core';
import type { ChoiceQuestion } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { DoublePress } from '../../../ui/double-press';
import { Icon } from '../../../ui/icon/icon';
import { MAX_CHOICES, MIN_CHOICES, newChoice } from '../questions';

type Choice = ChoiceQuestion['options'][number];

/** The choices of a question, in the order people see them. */
@Component({
  selector: 'app-choices',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Icon, InputTextModule],
  templateUrl: './choices.html',
  host: { class: 'grid gap-2', role: 'group', 'aria-label': 'Choices' },
})
export class Choices {
  readonly choices = model.required<Choice[]>();

  private readonly announcer = inject(LiveAnnouncer);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly removing = new DoublePress();
  private readonly moving = new DoublePress();
  protected readonly min = MIN_CHOICES;
  protected readonly max = MAX_CHOICES;

  protected write(id: string, label: string): void {
    this.choices.update((choices) => choices.map((choice) => (choice.id === id ? { ...choice, label } : choice)));
  }

  protected add(): void {
    const choice = newChoice();
    this.choices.update((choices) => [...choices, choice]);
    this.focus(`#choice-${choice.id}`);
  }

  /** Enter goes to the next choice, and makes one after the last. */
  protected next(index: number, event: Event): void {
    if ((event as KeyboardEvent).isComposing) return;
    event.preventDefault();
    // Held down, it would add one after the other.
    if ((event as KeyboardEvent).repeat) return;
    const after = this.choices()[index + 1];
    if (after) this.focus(`#choice-${after.id}`);
    else if (this.choices().length < MAX_CHOICES) this.add();
  }

  protected remove(index: number, event: MouseEvent): void {
    if (this.removing.isSecond(event)) return;
    this.choices.update((choices) => choices.filter((_, i) => i !== index));
    const { id } = this.choices()[Math.min(index, this.choices().length - 1)]!;
    this.focus(`#choice-${id}`);
  }

  protected moveUp(index: number, event: MouseEvent): void {
    if (this.moving.isSecond(event)) return;
    const choice = this.choices()[index]!;
    this.choices.update((choices) => [...choices.slice(0, index - 1), choice, choices[index - 1]!, ...choices.slice(index + 1)]);
    // At the top there is no way further up.
    this.focus(index === 1 ? `#choice-${choice.id}` : `[data-up="${choice.id}"] button`);
    void this.announcer.announce(`Choice moved to position ${index} of ${this.choices().length}`);
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }
}
