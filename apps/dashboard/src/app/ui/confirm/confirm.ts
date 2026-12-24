import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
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
    // At the start of a navigation: a `canDeactivate` guard asks after that, and its question stays.
    // And at its end, for what was asked while the old page was still there. A guard's question cannot be open by then,
    // because the navigation waits for the answer. A navigation that is cancelled or fails leaves the page, and the question.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationStart || event instanceof NavigationEnd),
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
