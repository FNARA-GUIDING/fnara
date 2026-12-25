import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import type { PreviewInput } from '@fnara/contracts';
import built from '@fnara/sdk/dist/fnara-preview.version.json';
import { ButtonModule } from 'primeng/button';
import { Callout } from '../callout/callout';
import { CROP_LEAST, cropAround, type Crop } from './crop';

/** Without the frame and its file after this long, the preview has failed. */
export const PREVIEW_TIMEOUT_MS = 15_000;
/** Smaller than this, the text of a card is hardly readable. A higher part is scrolled instead. */
const LEAST_SCALE = 0.6;

/** What `fnara-preview.js` puts on the window of the frame. */
interface PreviewWindow extends Window {
  ResizeObserver: typeof ResizeObserver;
  FnaraPreview?: { show(input: PreviewInput): void };
}

/**
 * The live preview: a frame that draws with the SDK's own code, so it shows what visitors see. The frame is a page of
 * its own (`preview.html`), as wide and high as asked for, and made smaller when there is less room than that. Of its
 * height, only the part around what is drawn is shown. Where that does not fit, it scrolls.
 * Every new `input` changes what is there.
 */
@Component({
  selector: 'app-preview-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout],
  templateUrl: './preview-frame.html',
  host: { class: 'block min-w-0' },
})
export class PreviewFrame {
  readonly input = input.required<PreviewInput>();
  /** What names the frame for screen readers, such as `Preview of step 2`. */
  readonly name = input.required<string>();
  /** Of the page that is drawn into, in CSS pixels. */
  readonly width = input.required<number>();
  readonly height = input.required<number>();
  /** The most that the frame may take on the screen. It is made smaller to keep to it, and then scrolls. */
  readonly maxHeight = input<number>();

  private readonly region = viewChild.required<ElementRef<HTMLElement>>('region');
  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly room = signal(0);
  private readonly drawn = signal<Crop | undefined>(undefined);
  protected readonly crop = computed((): Crop => this.drawn() ?? { top: 0, height: Math.min(CROP_LEAST, this.height()) });
  /** Never larger than it is, and never wider than the room there is. */
  protected readonly scale = computed(() => {
    const toWidth = Math.min(1, (this.room() || this.width()) / this.width());
    return Math.min(toWidth, Math.max(LEAST_SCALE, (this.maxHeight() ?? Infinity) / this.crop().height));
  });
  protected readonly shownHeight = computed(() => Math.round(Math.min(this.crop().height * this.scale(), this.maxHeight() ?? Infinity)));
  /** There is more than fits. By half a pixel and more: less is only the rounding of the scale. */
  protected readonly pans = computed(() => this.crop().height * this.scale() - this.shownHeight() > 0.5);

  protected readonly stage = signal<'loading' | 'ready' | 'failed' | 'outdated'>('loading');
  /** The file is there, and this input could not be drawn. */
  protected readonly undrawn = signal(false);
  /** A card higher than the frame scrolls inside it, and the keyboard has to get there. */
  protected readonly scrolls = signal(false);
  /** The keyboard is in the frame. `:focus` does not say so for what is inside one. */
  protected readonly focused = signal(false);
  /** Each try has a new frame. */
  protected readonly attempt = signal(1);
  private view?: PreviewWindow | undefined;
  /** How often a page was loaded into a frame. */
  private loads = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private sizes?: ResizeObserver;
  /** Of what is drawn in the frame. */
  private parts?: ResizeObserver;
  private destroyed = false;

  constructor() {
    this.await();
    afterNextRender(() => {
      this.sizes = new ResizeObserver(([entry]) => {
        // Hidden, it has no width: the last one stays.
        if (entry!.contentRect.width) this.room.set(entry!.contentRect.width);
      });
      this.sizes.observe(this.box().nativeElement);
    });
    effect(() => this.draw(this.input()));
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.timer);
      this.sizes?.disconnect();
      this.parts?.disconnect();
    });
  }

  protected retry(): void {
    // The button goes away.
    this.region().nativeElement.focus({ preventScroll: true });
    this.attempt.update((n) => n + 1);
    this.restart();
  }

  /** Forgets what was in the frame and waits for it anew. */
  private restart(): void {
    this.parts?.disconnect();
    this.drawn.set(undefined);
    this.scrolls.set(false);
    this.focused.set(false);
    this.undrawn.set(false);
    this.view = undefined;
    this.stage.set('loading');
    this.await();
  }

  /**
   * The page of the frame is there, or what the server or the browser shows in its place. A frame can load again, and
   * then has nothing of what was put into it.
   */
  protected async loaded(frame: HTMLIFrameElement): Promise<void> {
    const page = frame.contentDocument;
    // An empty frame loads before it gets its address.
    if (this.destroyed || page?.URL === 'about:blank') return;
    if (this.loads++ && this.stage() !== 'loading') this.restart();
    const load = this.loads;
    const isOld = () => this.destroyed || this.loads !== load || this.stage() !== 'loading';
    if (!page?.documentElement.hasAttribute('data-fnara-preview')) return this.fail();
    try {
      // Asked for afresh every time: it names the file that is deployed now.
      const answer = await fetch('fnara-preview.version.json', { cache: 'no-store', signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS) });
      const { version } = (await answer.json()) as { version: string };
      if (isOld()) return;
      // A newer file may take what this dashboard does not give it, and would draw it wrongly.
      if (version !== built.version) return this.fail('outdated');
      const script = page.createElement('script');
      script.onload = () => {
        if (isOld()) return;
        const view = frame.contentWindow as PreviewWindow | null;
        if (!view?.FnaraPreview) return this.fail();
        clearTimeout(this.timer);
        this.view = view;
        view.addEventListener('focus', () => this.focused.set(true), true);
        view.addEventListener('blur', () => this.focused.set(false), true);
        this.stage.set('ready');
        this.draw(this.input());
      };
      script.onerror = () => {
        if (!isOld()) this.fail();
      };
      script.src = `fnara-preview.js?v=${encodeURIComponent(version)}`;
      page.body.append(script);
    } catch {
      if (!isOld()) this.fail();
    }
  }

  private await(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fail(), PREVIEW_TIMEOUT_MS);
  }

  private fail(why: 'failed' | 'outdated' = 'failed'): void {
    clearTimeout(this.timer);
    this.stage.set(why);
  }

  protected reload(): void {
    location.reload();
  }

  private draw(input: PreviewInput): void {
    if (!this.view) return;
    try {
      this.view.FnaraPreview!.show(input);
      this.undrawn.set(false);
      this.follow();
    } catch (error) {
      console.error(error);
      this.undrawn.set(true);
    }
  }

  /**
   * Keeps the part that is shown around the card and the box for the element. Watched after each drawing, so that the
   * SDK has placed them again before they are measured: observers are told in the order they were made in.
   */
  private follow(): void {
    this.parts?.disconnect();
    const view = this.view!;
    const root = view.document.getElementById('fnara-overlay-root')?.shadowRoot;
    if (!root) return;
    const measure = () => {
      const boxes = [...root.querySelectorAll('.card, .stand-in')].map((part) => part.getBoundingClientRect()).filter((box) => box.height);
      // Without a size the frame is hidden: what was measured last stays.
      if (boxes.length) this.drawn.set(cropAround(Math.min(...boxes.map((box) => box.top)), Math.max(...boxes.map((box) => box.bottom)), this.height()));
      else if (!root.querySelector('.card')) this.drawn.set(undefined);
      this.scrolls.set([...root.querySelectorAll('.body')].some((body) => body.scrollHeight > body.clientHeight + 1));
    };
    this.parts = new view.ResizeObserver(measure);
    for (const part of root.querySelectorAll('.view, .card')) this.parts.observe(part);
    measure();
  }
}
