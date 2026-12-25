import { ChangeDetectionStrategy, Component, input, output, viewChild } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { Icon } from '../icon/icon';
import { Modal } from './modal';

/** A window with a heading over the page: `@if (open()) { <app-dialog heading="…" (closed)="open.set(false)">…</app-dialog> }`. */
@Component({
  selector: 'app-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Icon, Modal],
  templateUrl: './dialog.html',
})
export class Dialog {
  readonly heading = input.required<string>();
  /** As in `Modal`. */
  readonly backdropCloses = input(true);
  readonly closed = output<void>();
  private readonly modal = viewChild.required(Modal);

  close(): void {
    this.modal().close();
  }
}
