import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { linkUrlSchema } from '@fnara/contracts/schemas';
import { InputTextModule } from 'primeng/inputtext';

/** The page that something opens, and whether in a new tab. */
@Component({
  selector: 'app-page-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InputTextModule],
  templateUrl: './page-field.html',
  host: { class: 'grid gap-2' },
})
export class PageField {
  readonly url = input.required<string>();
  /** Null: there is no such choice here. */
  readonly newTab = input<boolean | null>(null);
  readonly label = input('Page');
  /** For the ids of the fields. */
  readonly name = input.required<string>();
  readonly changed = output<{ url?: string; newTab?: boolean }>();

  protected readonly isWrong = computed(() => this.url() !== '' && !linkUrlSchema.safeParse(this.url()).success);
}
