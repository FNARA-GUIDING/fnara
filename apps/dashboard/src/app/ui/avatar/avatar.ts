import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** The first letters of a name. Decoration: the name stands next to it. */
@Component({
  selector: 'app-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './avatar.html',
  host: { class: 'grid size-8 flex-none place-items-center rounded-full bg-primary-tint text-small font-medium text-primary-ink', 'aria-hidden': 'true' },
})
export class Avatar {
  readonly name = input.required<string>();

  protected readonly letters = computed(() =>
    this.name()
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => [...word][0])
      .join('')
      .toUpperCase(),
  );
}
