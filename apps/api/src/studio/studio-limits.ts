import { Inject, Injectable } from '@nestjs/common';

export interface StudioLimitValues {
  /** Links that one account may ask for in 10 minutes. */
  links: number;
  /** Starts that may fail in a minute from one address, for one project. */
  failedStarts: number;
}

export const STUDIO_LIMITS = Symbol('STUDIO_LIMITS');
export const DEFAULT_STUDIO_LIMITS: StudioLimitValues = { links: 20, failedStarts: 10 };

/** Counts in memory, for one instance of the API, like the other limits. */
class Window {
  private counts = new Map<string, number>();
  private ends = 0;

  constructor(
    private readonly ms: number,
    private readonly limit: number,
  ) {}

  /** False when there were too many. Otherwise counts this one. */
  take(name: string): boolean {
    if (Date.now() >= this.ends) {
      this.counts = new Map();
      this.ends = Date.now() + this.ms;
    }
    const count = this.counts.get(name) ?? 0;
    if (count >= this.limit) return false;
    this.counts.set(name, count + 1);
    return true;
  }

  giveBack(name: string): void {
    const count = this.counts.get(name);
    if (count) this.counts.set(name, count - 1);
  }
}

@Injectable()
export class StudioLimits {
  private readonly links: Window;
  private readonly starts: Window;

  constructor(@Inject(STUDIO_LIMITS) limits: StudioLimitValues) {
    this.links = new Window(10 * 60_000, limits.links);
    this.starts = new Window(60_000, limits.failedStarts);
  }

  allowLink(accountId: string): boolean {
    return this.links.take(accountId);
  }

  /** Counted before the start runs, so that many at once cannot get past the limit. `startWorked` takes it back. */
  allowStart(name: string): boolean {
    return this.starts.take(name);
  }

  startWorked(name: string): void {
    this.starts.giveBack(name);
  }
}
