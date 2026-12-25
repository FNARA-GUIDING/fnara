import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output } from '@angular/core';
import type { ElementTarget, TourStep } from '@fnara/contracts';
import { ElementInput, noElement } from '../../../ui/element-input/element-input';
import type { StepChange } from '../steps';
import type { Kept } from './step-settings.types';

const SIDES: Record<TourStep['placement'], string> = {
  auto: 'Wherever there is room',
  top: 'Above',
  bottom: 'Below',
  left: 'Left',
  right: 'Right',
  center: 'Middle of the window',
};
const SIZES: Record<TourStep['size'], string> = { small: 'Small', medium: 'Medium', large: 'Large' };

/** Where the card of a step is and how it looks. */
@Component({
  selector: 'app-element-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ElementInput],
  templateUrl: './element-settings.html',
  host: { class: 'grid gap-4' },
})
export class ElementSettings {
  readonly step = input.required<TourStep>();
  readonly kept = input.required<Kept>();
  readonly problem = input<string>();
  readonly changed = output<StepChange>();

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  protected readonly sides = Object.entries(SIDES);
  protected readonly sizes = Object.entries(SIZES);
  /** One side of the element, which may have no room for the card. */
  protected readonly hasSide = computed(() => !['auto', 'center'].includes(this.step().placement));

  protected pointAt(what: 'element' | 'nothing'): void {
    this.changed.emit((step) => {
      const kept = this.kept();
      if (what === 'nothing') {
        if (!step.element) return {};
        const { element, placement, reveal } = step;
        const was = kept.get(step.id);
        // What was typed to open something stays kept, also when that was switched off before.
        kept.set(step.id, { ...was, element, placement, reveal: reveal ?? was?.reveal, opened: !!reveal });
        // A card without an element is in the middle, and there is nothing to open something for.
        return { element: undefined, reveal: undefined, placement: 'center' };
      }
      if (step.element) return {};
      const was = kept.get(step.id);
      // A new step is in the middle. With an element, its card goes next to that.
      return { element: was?.element ?? noElement(), reveal: step.reveal ?? (was?.opened ? was.reveal : undefined), placement: was?.placement ?? (step.placement === 'center' ? 'auto' : step.placement) };
    });
  }

  protected setSide(select: HTMLSelectElement): void {
    const placement = select.value as TourStep['placement'];
    // Without an element, the middle is the only place, and the list takes itself away.
    if (placement === 'center' && !this.step().element && document.activeElement === select) this.host.querySelector<HTMLElement>('#step-size')!.focus();
    this.set({ placement });
  }

  protected setElement(element: ElementTarget): void {
    this.changed.emit((step) => (step.element ? { element } : {}));
  }

  protected set(change: Partial<TourStep>): void {
    this.changed.emit(() => change);
  }
}
