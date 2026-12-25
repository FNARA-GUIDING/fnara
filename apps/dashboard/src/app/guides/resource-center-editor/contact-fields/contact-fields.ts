import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { ContactAction, EventDefinition } from '@fnara/contracts';
import { contactActionSchema } from '@fnara/contracts/schemas';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { EventField } from '../../event-field/event-field';
import { PageField } from '../../page-field/page-field';
import { type SectionOf, newContactAction } from '../sections';

const ACTIONS: Record<ContactAction['type'], string> = { email: 'Writes an email', link: 'Opens a page', event: 'Opens your own chat' };

/** How people reach the customer from the resource center. */
@Component({
  selector: 'app-contact-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EventField, InputTextModule, PageField, TextareaModule],
  templateUrl: './contact-fields.html',
  host: { class: 'grid gap-4' },
})
export class ContactFields {
  readonly section = input.required<SectionOf<'contact'>>();
  readonly events = input.required<EventDefinition[]>();
  readonly changed = output<Partial<SectionOf<'contact'>>>();

  protected readonly actions = Object.entries(ACTIONS);
  protected readonly wrongEmail = computed(() => {
    const { action } = this.section();
    return action.type === 'email' && action.address !== '' && !contactActionSchema.safeParse(action).success;
  });

  protected choose(type: ContactAction['type']): void {
    this.changed.emit({ action: newContactAction(type) });
  }

  protected act(action: ContactAction): void {
    this.changed.emit({ action });
  }

  /** What may be left out is not saved while it is empty. */
  protected explain(text: string): void {
    this.changed.emit({ text: text.trim() ? text : undefined } as Partial<SectionOf<'contact'>>);
  }
}
