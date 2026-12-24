import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';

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

  constructor() {
    // A question is about the page it was asked on, so leaving that page answers it with no.
    // At the start of a navigation, not at its end: a `canDeactivate` guard asks in between, and that question stays.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.answer(false));
  }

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
