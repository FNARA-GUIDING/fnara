import { Directive, ElementRef, afterNextRender, inject, input, output } from '@angular/core';

/**
 * `<dialog appModal>` opens as soon as it is in the page. The browser keeps the focus inside, closes on Escape and gives the
 * focus back. Take it out of the page on `closed`, and close it with `close()` first: only then does the focus go back.
 * `autofocus` marks what gets the focus.
 */
@Directive({
  selector: 'dialog[appModal]',
  exportAs: 'modal',
  host: { '(close)': 'closed.emit()', '(mousedown)': 'pressedBeside($event)' },
})
export class Modal {
  /** Whether a press beside the dialog closes it. Escape always does. */
  readonly backdropCloses = input(true);
  readonly closed = output<void>();
  private readonly dialog: HTMLDialogElement = inject(ElementRef).nativeElement;

  constructor() {
    afterNextRender(() => this.dialog.showModal());
  }

  close(): void {
    this.dialog.close();
  }

  /** The dialog has no padding of its own, so only a press beside it lands on the element itself. */
  protected pressedBeside(event: MouseEvent): void {
    if (event.target !== this.dialog) return;
    if (this.backdropCloses()) this.close();
    // The dialog stays, so the focus stays where it was.
    else event.preventDefault();
  }
}
