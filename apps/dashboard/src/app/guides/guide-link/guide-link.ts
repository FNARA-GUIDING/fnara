import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output } from '@angular/core';
import type { FlowType } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { OtherGuides } from '../other-guides';
import { linkProblem } from './link-problem';

/** Chooses another guide, and says when that one cannot start. The editor around it provides `OtherGuides`. */
@Component({
  selector: 'app-guide-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule],
  templateUrl: './guide-link.html',
  host: { class: 'field' },
})
export class GuideLink {
  readonly flowId = input.required<string>();
  readonly label = input('Guide');
  /** For the id of the field. */
  readonly name = input.required<string>();
  /** Those that do not fit here. */
  readonly without = input<FlowType[]>([]);
  /** Only this type fits here. */
  readonly only = input<FlowType>();
  readonly chosen = output<string>();

  protected readonly others = inject(OtherGuides);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  protected readonly guides = computed(() => this.others.list().filter(({ type }) => !this.without().includes(type) && type === (this.only() ?? type)));
  /** Not one of those: archived, deleted, or the list is not there yet. */
  protected readonly unlisted = computed(() => {
    const id = this.flowId();
    if (!id || this.guides().some((guide) => guide.id === id)) return undefined;
    return this.others.all().find((guide) => guide.id === id)?.name ?? (this.others.state() === 'ready' ? 'A deleted guide' : 'The chosen guide');
  });
  protected readonly problem = computed(() => (this.others.state() === 'ready' ? linkProblem(this.flowId(), this.others.all()) : undefined));

  protected retry(): void {
    // The button goes while the list loads.
    this.host.querySelector('select')?.focus();
    this.others.retry();
  }
}
