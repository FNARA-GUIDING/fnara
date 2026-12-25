import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ResourceSection } from '@fnara/contracts';
import { InputTextModule } from 'primeng/inputtext';
import { GuideLink } from '../../guide-link/guide-link';
import { ContactFields } from '../contact-fields/contact-fields';
import { SectionItems } from '../section-items/section-items';
import { complete } from '../sections';

/** The title of one section, and what is in it. */
@Component({
  selector: 'app-section-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ContactFields, GuideLink, InputTextModule, SectionItems],
  templateUrl: './section-fields.html',
  host: { class: 'grid gap-4' },
})
export class SectionFields {
  readonly section = input.required<ResourceSection, ResourceSection>({ transform: complete });
  readonly changed = output<Partial<ResourceSection>>();

  /** The type is the one of the section: each has only controls for its own fields. */
  protected set(change: object): void {
    this.changed.emit(change as Partial<ResourceSection>);
  }
}
