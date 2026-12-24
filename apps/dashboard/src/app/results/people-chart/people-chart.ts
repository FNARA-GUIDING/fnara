import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import type { PeoplePerDay } from '@fnara/contracts';
import { count, people } from '../numbers';
import { ticks } from './scale';

const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const long = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

/** Two lines over the days, which differ in color and in shape. The pointer or the arrow keys read one day. The same as a table with `table`. */
@Component({
  selector: 'app-people-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './people-chart.html',
  host: { class: 'block' },
})
export class PeopleChart {
  /** At least two, oldest first. */
  readonly days = input.required<PeoplePerDay[]>();
  readonly table = input(false);

  protected readonly count = count;
  /** The day that is read. Other days, such as those of another period, start without one. */
  protected readonly at = linkedSignal<PeoplePerDay[], number | null>({ source: this.days, computation: () => null });

  private readonly scale = computed(() => ticks(Math.max(...this.days().flatMap(({ reached, completed }) => [reached, completed]))));
  protected readonly lines = computed(() => this.scale().map((value) => ({ value, text: count(value), y: this.y(value) })));
  protected readonly points = computed(() =>
    this.days().map(({ day, reached, completed }, i) => ({
      day: long.format(new Date(day)),
      reached,
      completed,
      x: this.x(i),
      reachedY: this.y(reached),
      completedY: this.y(completed),
    })),
  );
  protected readonly newestFirst = computed(() => this.points().slice().reverse());
  protected readonly reachedLine = computed(() => this.points().map(({ x, reachedY }) => `${x},${reachedY}`).join(' '));
  protected readonly completedLine = computed(() => this.points().map(({ x, completedY }) => `${x},${completedY}`).join(' '));
  protected readonly dates = computed(() => {
    const days = this.days();
    return [0, Math.floor((days.length - 1) / 2), days.length - 1].map((i) => short.format(new Date(days[i]!.day)));
  });
  protected readonly read = computed(() => {
    const at = this.at();
    return at === null ? null : this.points()[at]!;
  });
  /** For screen readers. */
  protected readonly said = computed(() => {
    const { day, reached, completed } = this.read() ?? this.points().at(-1)!;
    return `${day}: ${people(reached)} saw a guide, ${count(completed)} completed one`;
  });

  /** Both from 0 to 100, from the top left. */
  private x(i: number): number {
    return (i / (this.days().length - 1)) * 100;
  }

  private y(value: number): number {
    return 100 - (value / this.scale().at(-1)!) * 100;
  }

  protected point({ clientX, currentTarget }: PointerEvent): void {
    const { left, width } = (currentTarget as HTMLElement).getBoundingClientRect();
    this.go(Math.round(((clientX - left) / width) * (this.days().length - 1)));
  }

  protected press(event: KeyboardEvent): void {
    const last = this.days().length - 1;
    const at = this.at() ?? last;
    const to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    this.go(to);
  }

  protected go(to: number): void {
    this.at.set(Math.min(this.days().length - 1, Math.max(0, to)));
  }
}
