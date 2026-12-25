import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { EventDefinition } from '@fnara/contracts';
import { InputTextModule } from 'primeng/inputtext';

/** The name of an event that the customer's site sends. */
@Component({
  selector: 'app-event-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InputTextModule],
  templateUrl: './event-field.html',
  host: { class: 'field' },
})
export class EventField {
  readonly event = input.required<string>();
  /** What the site has sent, to choose from. */
  readonly events = input.required<EventDefinition[]>();
  /** For the ids of the fields. */
  readonly name = input.required<string>();
  readonly written = output<string>();

  protected readonly isNew = computed(() => this.events().length > 0 && this.event().trim() !== '' && !this.events().some(({ name }) => name === this.event()));
}
