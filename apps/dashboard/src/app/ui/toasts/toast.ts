import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Icon } from '../icon/icon';
import { Toasts } from './toasts';

/** Once, in `app.html`. Always in the page, because screen readers only announce changes in an element they already know. */
@Component({
  selector: 'app-toast',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './toast.html',
  host: { role: 'status', class: 'fixed bottom-5 w-max left-1/2 z-80 -translate-x-1/2' },
})
export class ToastView {
  protected readonly toasts = inject(Toasts);
}
