import { TestBed } from '@angular/core/testing';
import { Toasts } from './toasts';

describe('Toasts', () => {
  let toasts: Toasts;

  beforeEach(() => {
    vi.useFakeTimers();
    toasts = TestBed.inject(Toasts);
  });
  afterEach(() => vi.useRealTimers());

  it('goes away by itself, later when it has Undo', () => {
    toasts.show('Saved');
    vi.advanceTimersByTime(5000);
    expect(toasts.current()).toBeNull();

    toasts.show('Deleted', () => undefined);
    vi.advanceTimersByTime(5000);
    expect(toasts.current()?.text).toBe('Deleted');
    vi.advanceTimersByTime(5000);
    expect(toasts.current()).toBeNull();
  });

  it('gives a new toast its full time', () => {
    toasts.show('One');
    vi.advanceTimersByTime(4000);
    toasts.show('Two');
    vi.advanceTimersByTime(4000);
    expect(toasts.current()?.text).toBe('Two');
  });

  it('stays while it is paused', () => {
    toasts.show('Deleted', () => undefined);
    toasts.pause();
    vi.advanceTimersByTime(60_000);
    expect(toasts.current()).not.toBeNull();
    toasts.resume();
    vi.advanceTimersByTime(8000);
    expect(toasts.current()).toBeNull();
  });

  it('undoes once and closes', () => {
    const undo = vi.fn();
    toasts.show('Deleted', undo);
    toasts.undo();
    toasts.undo();
    expect(undo).toHaveBeenCalledTimes(1);
    expect(toasts.current()).toBeNull();
  });

  it('withdraws only the toast it is given', () => {
    const first = toasts.show('One');
    toasts.show('Two');
    toasts.withdraw(first);
    expect(toasts.current()?.text).toBe('Two');
    toasts.withdraw(toasts.show('Three'));
    expect(toasts.current()).toBeNull();
  });

  it('keeps a toast that Undo shows', () => {
    toasts.show('Archived', () => toasts.show('Restored'));
    toasts.undo();
    expect(toasts.current()?.text).toBe('Restored');
  });
});
