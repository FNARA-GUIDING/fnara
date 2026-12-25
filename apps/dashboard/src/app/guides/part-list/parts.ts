import { type Signal, computed, linkedSignal } from '@angular/core';

/** The hotspots or questions of a guide, and which one is chosen. They live in the draft: `change` writes them there. */
export class Parts<T extends { id: string }> {
  constructor(
    readonly all: Signal<T[]>,
    private readonly change: (change: (parts: T[]) => T[]) => void,
  ) {}

  /** When the chosen one is gone, the one that is now in its place is chosen, or the last one. */
  private readonly chosen = linkedSignal<T[], string | undefined>({
    source: () => this.all(),
    computation: (parts, previous) => {
      if (parts.some(({ id }) => id === previous?.value)) return previous!.value;
      const was = previous?.source.findIndex(({ id }) => id === previous.value) ?? 0;
      return parts[Math.min(Math.max(was, 0), parts.length - 1)]?.id;
    },
  });
  readonly index = computed(() => this.all().findIndex(({ id }) => id === this.chosen()));
  readonly selected = computed((): T | undefined => this.all()[this.index()]);

  select(id: string): void {
    this.chosen.set(id);
  }

  /** The new one is chosen. */
  insert(index: number, part: T): void {
    this.change((parts) => [...parts.slice(0, index), part, ...parts.slice(index)]);
    this.select(part.id);
  }

  remove(id: string): void {
    this.change((parts) => parts.filter((part) => part.id !== id));
  }

  move(from: number, to: number): void {
    this.change((parts) => {
      const others = parts.filter((_, index) => index !== from);
      return [...others.slice(0, to), parts[from]!, ...others.slice(to)];
    });
  }

  /** What becomes `undefined` is left out, as it is in the saved draft. The other fields and parts stay as they are. */
  edit(id: string, change: Partial<T>): void {
    this.change((parts) =>
      parts.map((part) => (part.id === id ? (Object.fromEntries(Object.entries({ ...part, ...change }).filter(([, value]) => value !== undefined)) as unknown as T) : part)),
    );
  }
}
