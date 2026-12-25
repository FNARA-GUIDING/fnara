import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import type { PreviewInput } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Callout } from '../callout/callout';

/** Without the frame and its file after this long, the preview has failed. */
export const PREVIEW_TIMEOUT_MS = 15_000;

/** What `fnara-preview.js` puts on the window of the frame. */
interface PreviewWindow {
  FnaraPreview?: { show(input: PreviewInput): void };
}

/**
 * The live preview: a frame that draws with the SDK's own code, so it shows what visitors see. The frame is a page of
 * its own (`preview.html`), as wide and high as asked for, and made smaller when there is less room than that.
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

  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly room = signal(0);
  /** Never larger than it is. */
  protected readonly scale = computed(() => Math.min(1, (this.room() || this.width()) / this.width()));

  protected readonly stage = signal<'loading' | 'ready' | 'failed'>('loading');
  /** The file is there, and this input could not be drawn. */
  protected readonly undrawn = signal(false);
  /** Each try has a new frame. */
  protected readonly attempt = signal(1);
  private view?: PreviewWindow;
  private timer?: ReturnType<typeof setTimeout>;
  private sizes?: ResizeObserver;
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
    });
  }

  protected retry(): void {
    this.view = undefined;
    this.stage.set('loading');
    this.attempt.update((n) => n + 1);
    this.await();
  }

  /** The page of the frame is there, or what the server or the browser shows in its place. */
  protected async loaded(frame: HTMLIFrameElement): Promise<void> {
    const attempt = this.attempt();
    const isOld = () => this.destroyed || this.attempt() !== attempt || this.stage() !== 'loading';
    const page = frame.contentDocument;
    // An empty frame loads before it gets its address.
    if (isOld() || page?.URL === 'about:blank') return;
    if (!page?.documentElement.hasAttribute('data-fnara-preview')) return this.fail();
    try {
      // Asked for afresh every time: it names the file that is deployed now.
      const answer = await fetch('fnara-preview.version.json', { cache: 'no-store', signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS) });
      const { version } = (await answer.json()) as { version: string };
      if (isOld()) return;
      const script = page.createElement('script');
      script.onload = () => {
        if (isOld()) return;
        const view = frame.contentWindow as PreviewWindow | null;
        if (!view?.FnaraPreview) return this.fail();
        clearTimeout(this.timer);
        this.view = view;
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

  private fail(): void {
    clearTimeout(this.timer);
    this.stage.set('failed');
  }

  private draw(input: PreviewInput): void {
    if (!this.view) return;
    try {
      this.view.FnaraPreview!.show(input);
      this.undrawn.set(false);
    } catch (error) {
      console.error(error);
      this.undrawn.set(true);
    }
  }
}
