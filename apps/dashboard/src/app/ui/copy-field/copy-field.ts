import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output, viewChild } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Toasts } from '../toasts/toasts';

/** Something to copy, such as a key, with its button. */
@Component({
  selector: 'app-copy-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, InputTextModule],
  templateUrl: './copy-field.html',
  host: { class: 'flex gap-2' },
})
export class CopyField {
  /** What it is: `Public key`. */
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  /** With the button or by hand. */
  readonly copied = output<void>();

  private readonly toasts = inject(Toasts);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.value());
      this.copied.emit();
      this.toasts.show(`${this.label()} copied`);
    } catch {
      // The browser does not allow it here. Selected, it is one key press away.
      this.field().nativeElement.select();
      this.toasts.show('Press Ctrl C to copy');
    }
  }
}
