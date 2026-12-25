import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { Callout } from '../../ui/callout/callout';
import type { Saving } from '../leave-draft';
import type { Translations } from '../translations/translations';

/** Says why a draft or its translations are not saved, with what can be done about it. Empty when all is well. */
@Component({
  selector: 'app-save-problems',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout],
  templateUrl: './save-problems.html',
})
export class SaveProblems {
  readonly editor = input.required<Saving>();
  readonly translations = input.required<Pick<Translations, 'problem' | 'flush'>>();
}
