import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import type { StepAdvance, TourStep } from '@fnara/contracts';
import { stepAdvanceSchema } from '@fnara/contracts/schemas';
import { InputTextModule } from 'primeng/inputtext';
import type { StepChange } from '../steps';
import type { Kept, StepProblems } from './step-settings.types';

/** The words follow what the tour player of the SDK does (`tour.ts`). */
const WAYS: Record<StepAdvance['type'], { label: string; hint: string }> = {
  button: { label: 'With a button of the card', hint: 'They press a button in the card.' },
  click: { label: 'When they click the element', hint: 'A click or a tap on the element.' },
  hover: { label: 'When they point at the element', hint: 'The mouse goes over it, or the keyboard moves to it. In the first half second after the card shows, this does not count. A click or a tap counts too.' },
  input: {
    label: 'When they type in the element',
    hint: 'The element is a text field, or has one inside. They go on when they pause, press Enter or leave the field. What they type is not kept.',
  },
};

const advanceTo = (minLength: string): StepAdvance => ({ type: 'input', minLength: minLength.trim() ? Number(minLength) : 0 });

/** How a step moves on to the next one. */
@Component({
  selector: 'app-advance-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InputTextModule],
  templateUrl: './advance-settings.html',
  host: { class: 'grid gap-4' },
})
export class AdvanceSettings {
  readonly step = input.required<TourStep>();
  readonly problems = input.required<StepProblems>();
  readonly kept = input.required<Kept>();
  readonly changed = output<StepChange>();

  protected readonly ways = Object.entries(WAYS);
  protected readonly hint = computed(() => WAYS[this.step().advance.type].hint);
  /** With a button, what is wrong about the element is said where the element is chosen. */
  protected readonly problem = computed(() => (this.step().advance.type === 'button' ? this.problems().blocks : this.problems().element));
  /** As it is in the field, also while it is no number the draft can hold. */
  protected readonly length = linkedSignal(() => {
    const { advance } = this.step();
    return advance.type === 'input' ? String(advance.minLength) : '';
  });
  protected readonly wrongLength = computed(() => !stepAdvanceSchema.safeParse(advanceTo(this.length())).success);
  protected choose(type: StepAdvance['type']): void {
    this.changed.emit((step) => {
      const kept = this.kept();
      if (step.advance.type === 'input') kept.set(step.id, { ...kept.get(step.id), minLength: step.advance.minLength });
      return { advance: type === 'input' ? { type, minLength: kept.get(step.id)?.minLength ?? 1 } : { type } };
    });
  }

  /**
   * Once the field is left or Enter is pressed, not at each key: the start of a wrong text, such as the 1 of 1.5, is a
   * number too. A draft with any other number could not be saved, so it keeps the last good one.
   */
  protected save(text: string): void {
    const advance = advanceTo(text);
    if (stepAdvanceSchema.safeParse(advance).success) this.changed.emit((step) => (step.advance.type === 'input' ? { advance } : {}));
  }
}
