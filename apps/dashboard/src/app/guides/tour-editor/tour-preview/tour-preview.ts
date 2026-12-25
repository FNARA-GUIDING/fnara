import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import type { TourContent, TourStep } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { languageName } from '../../../settings/languages/language-names';
import { ReleaseSettingsStore } from '../../../settings/release-settings';
import { LoadState } from '../../../ui/load-state/load-state';
import { Panel } from '../../../ui/panel/panel';
import { PreviewFrame } from '../../../ui/preview-frame/preview-frame';
import { previewInput } from './preview-input';

/**
 * The pages that are drawn into. A desktop one is only as large as the card needs, so its text stays readable when it
 * is made smaller to fit; a large card needs more. Both have the same shape, so the box does not change its height.
 * The phone one is as narrow as a phone, where the SDK draws the card narrower and may put it on another side.
 */
const SIZES = { desktop: { width: 560, height: 448 }, large: { width: 720, height: 576 }, phone: { width: 390, height: 640 } } as const;
type Device = 'desktop' | 'phone';

/**
 * The chosen step as a visitor sees it, in the look and a language of the workspace. Beside the settings it is always
 * there; on a narrow screen it opens with a button.
 */
@Component({
  selector: 'app-tour-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, LoadState, Panel, PreviewFrame],
  providers: [ReleaseSettingsStore],
  templateUrl: './tour-preview.html',
  host: { class: 'block min-w-0' },
})
export class TourPreview {
  readonly guideId = input.required<string>();
  readonly content = input.required<TourContent | undefined>();
  /** The id of the chosen step, or undefined when the tour has none. */
  readonly stepId = input.required<string | undefined>();

  protected readonly settings = inject(ReleaseSettingsStore).settings;
  protected readonly devices: { id: Device; label: string }[] = [
    { id: 'desktop', label: 'Desktop' },
    { id: 'phone', label: 'Phone' },
  ];
  protected readonly device = signal<Device>('desktop');
  protected readonly size = computed(() => SIZES[this.device() === 'desktop' && this.step()?.size === 'large' ? 'large' : this.device()]);
  /** Only matters on a narrow screen. */
  protected readonly open = signal(false);

  private readonly ready = computed(() => (this.settings.hasValue() ? this.settings.value() : undefined));
  protected readonly languages = computed(() => {
    const languages = this.ready()?.languages;
    return languages ? [languages.main, ...languages.others].map(({ code }) => ({ code, name: languageName(code) })) : [];
  });
  /** The chosen language, as long as the workspace has it. */
  protected readonly language = linkedSignal<string[], string>({
    source: () => this.languages().map(({ code }) => code),
    computation: (codes, before) => (before && codes.includes(before.value) ? before.value : (codes[0] ?? '')),
  });

  protected readonly steps = computed(() => this.content()?.steps ?? []);
  protected readonly index = computed(() => this.steps().findIndex(({ id }) => id === this.stepId()));
  private readonly step = computed((): TourStep | undefined => this.steps()[this.index()]);

  protected readonly preview = computed(() => {
    const settings = this.ready();
    return settings && previewInput(this.guideId(), this.content(), this.stepId(), settings, this.language());
  });

  /** What the picture cannot say for itself. */
  protected readonly note = computed(() => {
    const step = this.step();
    if (!step) return 'Add a step to see it here.';
    if (!step.blocks?.length) return 'This step is empty. Add a block and it shows here.';
    if (step.element) return 'The grey box stands for the element on your website.';
    if ((step.placement ?? 'center') !== 'center') return 'No element is chosen yet. The grey box stands where it would be.';
    return '';
  });
}
