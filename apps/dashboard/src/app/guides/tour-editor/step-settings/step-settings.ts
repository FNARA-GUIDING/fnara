import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { TourStep } from '@fnara/contracts';
import { Panel } from '../../../ui/panel/panel';
import type { StepChange } from '../steps';
import { AdvanceSettings } from './advance-settings';
import { ElementSettings } from './element-settings';
import { MissingSettings } from './missing-settings';
import { SkipSettings } from './skip-settings';
import { stepProblems } from './step-problems';
import type { Kept } from './step-settings.types';

/** How the selected step behaves: everything of it but its blocks. */
@Component({
  selector: 'app-step-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AdvanceSettings, ElementSettings, MissingSettings, Panel, SkipSettings],
  templateUrl: './step-settings.html',
  host: { class: 'block min-w-0' },
})
export class StepSettings {
  readonly step = input.required<TourStep>();
  readonly changed = output<StepChange>();

  protected readonly problems = computed(() => stepProblems(this.step()));
  protected readonly kept: Kept = new Map();
}
