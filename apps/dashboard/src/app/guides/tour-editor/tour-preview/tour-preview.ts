import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import type { TourContent, TourStep } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { languageName } from '../../../settings/languages/language-names';
import { ReleaseSettingsStore } from '../../../settings/release-settings';
import { LoadState } from '../../../ui/load-state/load-state';
import { Panel } from '../../../ui/panel/panel';
import { PreviewFrame } from '../../../ui/preview-frame/preview-frame';
import { previewInput } from './preview-input';

/**
 * The pages that are drawn into. They are as high as a real window: the SDK limits a picture to a part of that, and a
 * long card to all of it, so a lower page would draw them smaller than visitors see them. Only the part around the
 * card is shown. A desktop one is no wider than the card needs, so its text stays readable when it is made smaller to
 * fit; a large card needs more. The phone one is as large as the page of a phone, where the SDK draws the card narrower
 * and may put it on another side.
 */
const SIZES = { desktop: { width: 560, height: 900 }, large: { width: 720, height: 900 }, phone: { width: 390, height: 740 } } as const;
type Device = 'desktop' | 'phone';

/** The top bar of the dashboard, under which the preview stays. */
const BAR = 60;
/** What has to stay free below a preview that stays in view: room to edit a block in. */
const BENEATH = 260;
/** Lower than this, a preview that stays is too small to tell much. */
const LEAST_STAGE = 200;
/** Between the preview and a focused field below it. */
const GAP = 16;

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
  host: { class: 'block min-w-0', '[class]': 'stageLimit() ? "@min-[960px]:sticky @min-[960px]:top-15 @min-[960px]:z-5 @min-[960px]:bg-ground" : ""' },
})
export class TourPreview {
  readonly guideId = input.required<string>();
  readonly content = input.required<TourContent | undefined>();
  /** The id of the chosen step, or undefined when the tour has none. */
  readonly stepId = input.required<string | undefined>();

  /**
   * The most the preview's frame may take, when the window is high enough for the preview to stay in view while the
   * blocks below it are edited. Undefined when it scrolls away with the rest.
   */
  protected readonly stageLimit = signal<number | undefined>(undefined);
  /** How much of the top of the window is taken then. What gets the focus below has to stay under that. */
  readonly covered = signal<number | undefined>(undefined);
  private readonly toggle = viewChild.required<ElementRef<HTMLElement>>('toggle');

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      let height = 0;
      const measure = () => {
        // The button that opens the preview is only on a narrow screen.
        const wide = !this.toggle().nativeElement.offsetWidth;
        const stage = host.querySelector<HTMLElement>('app-preview-frame [data-stage]');
        const around = stage ? host.offsetHeight - stage.offsetHeight : 0;
        const most = window.innerHeight - BAR - around - BENEATH;
        const limit = wide && stage && most >= LEAST_STAGE ? most : undefined;
        this.stageLimit.set(limit);
        this.covered.set(limit === undefined ? undefined : BAR + host.offsetHeight + GAP);
        // A card that grows while one types makes the preview grow over the field being typed into.
        if (limit !== undefined && host.offsetHeight > height) this.uncover(host);
        height = host.offsetHeight;
      };
      const sizes = new ResizeObserver(measure);
      sizes.observe(host);
      window.addEventListener('resize', measure);
      destroyed.onDestroy(() => {
        sizes.disconnect();
        window.removeEventListener('resize', measure);
      });
    });
  }

  /** Scrolls a focused field that the preview lies over out from under it, as far as its end stays in the window. */
  private uncover(host: HTMLElement): void {
    const field = document.activeElement;
    // Only what is edited below the preview: the list and the settings are beside it.
    if (!field || host.contains(field) || !host.parentElement!.contains(field)) return;
    const box = field.getBoundingClientRect();
    const { bottom } = host.getBoundingClientRect();
    // One that was scrolled away, above the window, is left there.
    if (box.top >= bottom || box.bottom <= BAR) return;
    const by = Math.min(bottom + GAP - box.top, Math.max(0, window.innerHeight - box.bottom));
    window.scrollBy({ top: -by, behavior: 'instant' });
  }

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
