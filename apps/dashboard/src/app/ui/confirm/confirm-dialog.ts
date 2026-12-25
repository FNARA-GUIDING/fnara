import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, signal, viewChild } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Icon } from '../icon/icon';
import { Confirm, type ConfirmQuestion } from './confirm';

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

  /** The question that the open dialog shows. */
  private shown: ConfirmQuestion | null = null;

  constructor() {
    afterRenderEffect(() => {
      const dialog = this.dialog().nativeElement;
      const question = this.confirm.question();
      this.shown = question;
      if (question) {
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

  /**
   * Escape closes the dialog by itself. The event comes a moment after the closing, so it can also arrive when the next
   * question has been asked, and must not answer that one.
   */
  protected closed(): void {
    if (!this.dialog().nativeElement.open && this.confirm.question() === this.shown) this.confirm.answer(false);
  }

  /** The dialog has no padding of its own, so only a press beside it lands on the element itself. */
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.confirm.answer(false);
  }
}
