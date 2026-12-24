import { Injectable, signal } from '@angular/core';

export interface ConfirmQuestion {
  title: string;
  text: string;
  /** What the button does: `Delete guide`, not `OK`. */
  action: string;
  /** The button is violet unless this is set. */
  danger?: boolean;
  /** The person has to type this first. For what cannot be undone. */
  typeToConfirm?: string;
}

/** Asks before something that is hard to undo. For everything else, do it and offer Undo in a toast. */
@Injectable({ providedIn: 'root' })
export class Confirm {
  private readonly _question = signal<ConfirmQuestion | null>(null);
  private resolve?: (yes: boolean) => void;

  /** Shown by the dialog in `app.html`. */
  readonly question = this._question.asReadonly();

  /** True when the person agrees. */
  ask(question: ConfirmQuestion): Promise<boolean> {
    this.answer(false);
    this._question.set(question);
    return new Promise((resolve) => (this.resolve = resolve));
  }

  answer(yes: boolean): void {
    this._question.set(null);
    this.resolve?.(yes);
    this.resolve = undefined;
  }
}
