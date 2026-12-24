import { ChangeDetectionStrategy, Component, inject, linkedSignal, signal } from '@angular/core';
import type { ReleaseSettings } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Callout } from '../../ui/callout/callout';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { ReleaseSettingsStore } from '../release-settings';
import { readLimit } from './read-limit';

export const MAX_PER_DAY = 1000;
/** A year. */
export const MAX_HOURS = 8760;

/** How often guides may come up by themselves. An empty field is no limit. */
@Component({
  selector: 'app-limit-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, InputTextModule, LoadState, Panel],
  providers: [ReleaseSettingsStore],
  templateUrl: './limits.html',
  host: { class: 'contents' },
})
export class LimitSettings {
  protected readonly store = inject(ReleaseSettingsStore);
  /** What the fields start with. A later answer does not replace what was typed since. */
  protected readonly frequency = linkedSignal<ReleaseSettings['frequency'] | undefined, ReleaseSettings['frequency'] | undefined>({
    source: () => (this.store.settings.hasValue() ? this.store.settings.value()?.frequency : undefined),
    computation: (saved, before) => before?.value ?? saved,
  });
  protected readonly max = { perDay: MAX_PER_DAY, hours: MAX_HOURS };
  protected readonly wrong = signal<{ perDay: boolean; hours: boolean }>({ perDay: false, hours: false });

  protected save(perDay: HTMLInputElement, hours: HTMLInputElement): void {
    const maxPerDay = readLimit(perDay, MAX_PER_DAY);
    const hoursBetween = readLimit(hours, MAX_HOURS);
    this.wrong.set({ perDay: maxPerDay === null, hours: hoursBetween === null });
    if (maxPerDay === null) return perDay.focus();
    if (hoursBetween === null) return hours.focus();
    void this.store.save({ frequency: { ...(maxPerDay && { maxPerDay }), ...(hoursBetween && { hoursBetween }) } }, 'Limits saved');
  }
}
