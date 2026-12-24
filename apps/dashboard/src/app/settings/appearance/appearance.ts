import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import type { Theme } from '@fnara/contracts';
import { themeSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { isHardToSee, textOn } from '../../../theme/guide-colors';
import { Callout } from '../../ui/callout/callout';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { ReleaseSettingsStore } from '../release-settings';

/** The look of every guide, with an example that changes along. */
@Component({
  selector: 'app-appearance-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, InputTextModule, LoadState, Panel],
  providers: [ReleaseSettingsStore],
  templateUrl: './appearance.html',
  host: { class: 'contents' },
})
export class AppearanceSettings {
  protected readonly store = inject(ReleaseSettingsStore);
  protected readonly fonts = ['system-ui, sans-serif', 'Inter, sans-serif', 'Arial, sans-serif', 'Verdana, sans-serif', 'Georgia, serif'];

  /** What is typed, which can be wrong for a moment. It starts with what is saved. A later answer does not replace what was typed since. */
  protected readonly typed = linkedSignal<Theme | undefined, Theme | undefined>({
    source: () => (this.store.settings.hasValue() ? this.store.settings.value()?.theme : undefined),
    computation: (saved, before) => before?.value ?? saved,
  });
  /** The last value of each that is right, so that the example does not jump back while somebody types. */
  protected readonly shown = linkedSignal<Theme | undefined, Theme | undefined>({
    source: this.typed,
    computation: (typed, before) => {
      if (!typed) return undefined;
      const last = before?.value ?? typed;
      const { accentColor, fontFamily, radius } = themeSchema.shape;
      return {
        accentColor: accentColor.safeParse(typed.accentColor).data ?? last.accentColor,
        fontFamily: fontFamily.safeParse(typed.fontFamily).data ?? last.fontFamily,
        radius: radius.safeParse(typed.radius).data ?? last.radius,
      };
    },
  });
  protected readonly textColor = computed(() => textOn(this.shown()!.accentColor));
  protected readonly hardToSee = computed(() => isHardToSee(this.shown()!.accentColor));
  private readonly showWrong = signal(false);
  protected readonly wrong = computed(() => {
    const parsed = themeSchema.safeParse(this.typed());
    return new Set(parsed.success || !this.showWrong() ? [] : parsed.error.issues.map(({ path }) => path[0]));
  });

  protected change(part: Partial<Theme>): void {
    this.typed.update((theme) => theme && { ...theme, ...part });
  }

  protected save(form: HTMLElement): void {
    const parsed = themeSchema.safeParse(this.typed());
    this.showWrong.set(!parsed.success);
    if (parsed.success) void this.store.save({ theme: parsed.data }, 'Look saved');
    else form.querySelector<HTMLElement>(parsed.error.issues[0]?.path[0] === 'accentColor' ? '#theme-color' : '#theme-font')?.focus();
  }
}
