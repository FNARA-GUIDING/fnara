import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, signal, viewChild } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Icon } from '../icon/icon';
import { Confirm } from './confirm';

/** Once, in `app.html`. The browser's own dialog keeps the focus inside, closes on Escape and gives the focus back. */
@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Icon, InputTextModule],
  templateUrl: './confirm-dialog.html',
})
export class ConfirmDialog {
  protected readonly confirm = inject(Confirm);
  protected readonly typed = signal('');
  protected readonly ready = computed(() => {
    const word = this.confirm.question()?.typeToConfirm;
    return !word || this.typed().trim() === word;
  });
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterRenderEffect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.confirm.question()) {
        this.typed.set('');
        if (!dialog.open) dialog.showModal();
        // The field if there is one, else Cancel: the safe answer.
        dialog.querySelector<HTMLElement>('input, footer button')?.focus();
      } else {
        dialog.close();
      }
    });
  }

  protected agree(): void {
    if (this.ready()) this.confirm.answer(true);
  }

  /** The dialog has no padding of its own, so only a press beside it lands on the element itself. */
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.confirm.answer(false);
  }
}
