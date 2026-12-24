import { Injectable, signal } from '@angular/core';

export interface Toast {
  text: string;
  undo?: () => void;
}

const SHOWN_MS = 4500;
/** Longer, because the person has to read it and then decide. */
const SHOWN_WITH_UNDO_MS = 8000;

/** A short message at the bottom of the screen. A new one takes the place of the last. */
@Injectable({ providedIn: 'root' })
export class Toasts {
  private readonly _current = signal<Toast | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  /** Shown by `app-toast` in `app.html`. */
  readonly current = this._current.asReadonly();

  show(text: string, undo?: () => void): Toast {
    const toast = { text, undo };
    this._current.set(toast);
    this.resume();
    return toast;
  }

  /** Closes this toast, for example when its Undo no longer applies. One that took its place stays. */
  withdraw(toast: Toast): void {
    if (this._current() === toast) this.dismiss();
  }

  undo(): void {
    const undo = this._current()?.undo;
    // First, so a toast that Undo itself shows is not closed.
    this.dismiss();
    undo?.();
  }

  dismiss(): void {
    this.pause();
    this._current.set(null);
  }

  /** It stays while someone points at it or has the focus in it. */
  pause(): void {
    clearTimeout(this.timer);
  }

  resume(): void {
    this.pause();
    const toast = this._current();
    if (toast) this.timer = setTimeout(() => this.dismiss(), toast.undo ? SHOWN_WITH_UNDO_MS : SHOWN_MS);
  }
}
