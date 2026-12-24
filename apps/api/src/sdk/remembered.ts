/** A change made through another instance of the API counts after this. Together with the request itself, well under a minute. */
const FRESH_MS = 30_000;
/** From here on a new value is fetched on the side, so that callers do not wait for a slow database. */
const REFRESH_MS = 15_000;
const RETRY_MS = 1_000;
const MAX_ENTRIES = 10_000;

interface Entry<T> {
  until: number;
  refreshAt: number;
  value: Promise<T>;
}

/** Keeps what `load` found for a moment, so that events do not cost a query each. */
export class Remembered<T> {
  private readonly entries = new Map<string, Entry<T>>();

  constructor(private readonly load: (name: string) => Promise<T>) {}

  get(name: string): Promise<T> {
    const entry = this.entries.get(name);
    if (!entry || entry.until <= Date.now()) {
      const fresh = this.start(name);
      this.keep(name, fresh);
      fresh.value.catch(() => this.entries.get(name) === fresh && this.entries.delete(name));
      return fresh.value;
    }
    if (entry.refreshAt <= Date.now()) {
      entry.refreshAt = Infinity;
      const fresh = this.start(name);
      fresh.value.then(
        // Not when `forget` was called in the meantime: this may be from before the change.
        () => this.entries.get(name) === entry && this.keep(name, fresh),
        () => (entry.refreshAt = Date.now() + RETRY_MS),
      );
    }
    return entry.value;
  }

  forget(): void {
    this.entries.clear();
  }

  /** Counted from before the query, so an answer is never older than it seems. */
  private start(name: string): Entry<T> {
    const now = Date.now();
    return { until: now + FRESH_MS, refreshAt: now + REFRESH_MS, value: this.load(name) };
  }

  private keep(name: string, entry: Entry<T>): void {
    // Deleted first: a map keeps the place of a key it has, and the oldest goes when there are too many.
    this.entries.delete(name);
    this.entries.set(name, entry);
    if (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
  }
}
