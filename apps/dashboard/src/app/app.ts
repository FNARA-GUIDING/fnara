import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Confirm } from './ui/confirm/confirm';
import { ConfirmDialog } from './ui/confirm/confirm-dialog';
import { ToastView } from './ui/toasts/toast';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConfirmDialog, RouterOutlet, ToastView],
  templateUrl: './app.html',
})
export class App {
  /** The dialog is loaded with the first question. */
  protected readonly confirm = inject(Confirm);
}
