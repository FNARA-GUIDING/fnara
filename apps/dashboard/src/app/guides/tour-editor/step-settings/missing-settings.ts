import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output } from '@angular/core';
import type { ElementTarget, TourStep } from '@fnara/contracts';
import { ElementInput, noElement } from '../../../ui/element-input/element-input';
import type { StepChange } from '../steps';
import type { Kept } from './step-settings.types';

/** The words follow what the tour player of the SDK does (`tour.ts`). */
const MISSING: Record<TourStep['onMissing'], { label: string; hint: string }> = {
  wait: { label: 'Wait, then go to the next step', hint: 'Waits up to 15 seconds. Then the step is passed over. When it is the last one, the tour stops and does not count as completed.' },
  skip: { label: 'Go to the next step at once', hint: 'After a click, a new page or opening something, it still waits a second. On the last step the tour stops, not completed.' },
  center: { label: 'Show the card in the middle', hint: 'Waits 3 seconds. Then the card shows in the middle of the window.' },
};

const REVEAL_HINTS: Record<NonNullable<TourStep['reveal']>['action'], string> = {
  hover: 'For a closed menu or tab. A menu that opens with CSS :hover alone does not open.',
  click: 'For a closed menu or tab. Clicked only while the element cannot be seen.',
};

/** For an element that is not there: what may open it first, and what happens when it does not come. */
@Component({
  selector: 'app-missing-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ElementInput],
  templateUrl: './missing-settings.html',
  host: { class: 'grid gap-4 empty:hidden' },
})
export class MissingSettings {
  readonly step = input.required<TourStep>();
  readonly kept = input.required<Kept>();
  readonly problem = input<string>();
  readonly changed = output<StepChange>();

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  protected readonly options = Object.entries(MISSING);
  protected readonly hint = computed(() => MISSING[this.step().onMissing].hint);
  protected readonly revealHint = computed(() => {
    const { reveal } = this.step();
    return reveal && REVEAL_HINTS[reveal.action];
  });

  protected setMissing(onMissing: TourStep['onMissing']): void {
    this.changed.emit(() => ({ onMissing }));
  }

  protected setReveal(select: HTMLSelectElement): void {
    const action = select.value as 'none' | NonNullable<TourStep['reveal']>['action'];
    // Without an element, this list takes itself away once nothing is opened. The next one is in the part below.
    if (action === 'none' && !this.step().element && document.activeElement === select) this.host.parentElement!.querySelector<HTMLElement>('#step-skip')!.focus();
    this.changed.emit((step) => {
      const kept = this.kept();
      if (action === 'none') {
        if (step.reveal) kept.set(step.id, { ...kept.get(step.id), reveal: step.reveal });
        return { reveal: undefined };
      }
      return { reveal: { action, element: step.reveal?.element ?? kept.get(step.id)?.reveal?.element ?? noElement() } };
    });
  }

  protected setRevealElement(element: ElementTarget): void {
    this.changed.emit((step) => (step.reveal ? { reveal: { ...step.reveal, element } } : {}));
  }
}
