import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ElementTarget, TourStep } from '@fnara/contracts';
import { ElementInput, noElement } from '../../../ui/element-input/element-input';
import type { StepChange } from '../steps';
import type { Kept } from './step-settings.types';

/** When a step is left out. */
@Component({
  selector: 'app-skip-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ElementInput],
  templateUrl: './skip-settings.html',
  host: { class: 'grid gap-4' },
})
export class SkipSettings {
  readonly step = input.required<TourStep>();
  readonly kept = input.required<Kept>();
  readonly changed = output<StepChange>();

  protected setSkip(is: 'never' | NonNullable<TourStep['skipWhen']>['is']): void {
    this.changed.emit((step) => {
      const kept = this.kept();
      if (is === 'never') {
        if (step.skipWhen) kept.set(step.id, { ...kept.get(step.id), skipWhen: step.skipWhen });
        return { skipWhen: undefined };
      }
      return { skipWhen: { is, element: step.skipWhen?.element ?? kept.get(step.id)?.skipWhen?.element ?? noElement() } };
    });
  }

  protected setElement(element: ElementTarget): void {
    this.changed.emit((step) => (step.skipWhen ? { skipWhen: { ...step.skipWhen, element } } : {}));
  }
}
