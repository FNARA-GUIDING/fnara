import { ChangeDetectionStrategy, Component, computed, input, type ResourceRef } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { failureMessage } from '../../core/api/api-failure';
import { Callout } from '../callout/callout';

/** What a page shows until it has its data: `@if (guides.hasValue()) { … } @else { <app-load-state [of]="guides" /> }`. */
@Component({
  selector: 'app-load-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout],
  templateUrl: './load-state.html',
  host: { class: 'block' },
})
export class LoadState {
  readonly of = input.required<ResourceRef<unknown>>();

  protected readonly problem = computed(() => {
    const error = this.of().error();
    return error && failureMessage(error);
  });
}
