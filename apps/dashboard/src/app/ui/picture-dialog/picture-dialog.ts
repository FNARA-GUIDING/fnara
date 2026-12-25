import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, inject, signal, viewChild } from '@angular/core';
import type { Picture, PictureType } from '@fnara/contracts';
import { MAX_PICTURE_BYTES, MAX_SVG_BYTES, newPictureSchema, pictureTypeSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { PictureUploads } from '../../core/pictures/picture-uploads';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Dialog } from '../dialog/dialog';
import { DOUBLE_PRESS_MS } from '../double-press';
import { Icon } from '../icon/icon';

/** A picture as a guide, article or theme keeps it. An empty `alt` marks one that is only decoration. */
export interface ChosenPicture {
  /** Where the picture itself is kept and not its address, as for the cover of an update. */
  assetId: string;
  url: string;
  alt: string;
}

/** The narrowest copy that is at least this wide, or else the picture itself. */
const sharpEnough = ({ url, variants }: Picture, width: number) => variants.find((variant) => variant.width >= width)?.url ?? url;

/** Where the person is in the dialog. */
type Stage =
  | { at: 'choose'; problem?: string }
  | { at: 'sending'; name: string; percent: number }
  | { at: 'checking'; name: string }
  | { at: 'failed'; file: File; problem: string; sent?: string }
  | { at: 'describe'; assetId: string; url: string };

const NAMES: Record<PictureType, string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/gif': 'GIF',
  'image/webp': 'WebP',
  'image/avif': 'AVIF',
  'image/svg+xml': 'SVG',
};

const TYPES = pictureTypeSchema.options;
/** Not broken between the number and its unit. */
const megabytes = (bytes: number) => `${bytes / 1024 / 1024}\u00a0MB`;
const LIMITS = `${TYPES.slice(0, -1).map((type) => NAMES[type]).join(', ')} or ${NAMES[TYPES.at(-1)!]}, up to ${megabytes(MAX_PICTURE_BYTES)} (SVG up to ${megabytes(MAX_SVG_BYTES)}).`;

/**
 * Asks for a picture: the person uploads a file of theirs to the workspace and says what it shows. Put one
 * `<app-picture-dialog #pictures />` on a page of a workspace, and call `pictures.ask(width)`. Whoever may see the
 * page may upload, as in the API: every member of the workspace.
 */
@Component({
  selector: 'app-picture-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Dialog, Icon, InputTextModule],
  templateUrl: './picture-dialog.html',
  // What is dropped beside the target, such as a file or a link, would open in place of the page.
  host: { '(keydown.enter)': 'pressOnce($event)', '(window:dragover)': 'keepPage($event)', '(window:drop)': 'keepPage($event)' },
})
export class PictureDialog {
  private readonly uploads = inject(PictureUploads);
  private readonly current = inject(CurrentWorkspace);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly dialog = viewChild(Dialog);

  protected readonly limits = LIMITS;
  protected readonly accept = TYPES.join(',');
  protected readonly open = signal(false);
  protected readonly stage = signal<Stage>({ at: 'choose' });
  protected readonly dragging = signal(false);
  protected readonly alt = signal('');
  protected readonly decorative = signal(false);
  protected readonly undescribed = signal(false);

  private answer?: (picture: ChosenPicture | null) => void;
  private result: ChosenPicture | null = null;
  private width = 0;
  private attempt?: AbortController;
  /** The time stamp of the last press that put other buttons where the pressed one was. */
  private swappedAt = -Infinity;

  constructor() {
    // Leaving the page takes the dialog with it, and ends what is under way.
    inject(DestroyRef).onDestroy(() => this.finish(null));
  }

  /**
   * The picture the person chose, or null when they changed their mind or left the page. `width`: how many pixels of a
   * screen the picture has to fill where it goes. The address is that of the smallest copy that is sharp enough there.
   * The description starts empty, also for a replacement: the old one was about another picture.
   */
  ask(width: number): Promise<ChosenPicture | null> {
    this.finish(null);
    this.width = width;
    this.result = null;
    this.swappedAt = -Infinity;
    this.alt.set('');
    this.decorative.set(false);
    this.undescribed.set(false);
    this.dragging.set(false);
    this.stage.set({ at: 'choose' });
    this.open.set(true);
    return new Promise((resolve) => (this.answer = resolve));
  }

  /** Closing the dialog first gives the focus back to where it was. */
  protected close(result: ChosenPicture | null = null): void {
    this.result = result;
    this.dialog()?.close();
  }

  /**
   * A second click or Enter right after "Try again" or "Choose another file" was meant for that button, and can land on
   * Cancel: the chosen file would be lost without a word. Key presses count too, so this does not look at `detail`.
   */
  protected cancel(event: MouseEvent): void {
    if (event.timeStamp - this.swappedAt >= DOUBLE_PRESS_MS) this.close();
  }

  protected finish(picture: ChosenPicture | null): void {
    this.attempt?.abort();
    this.open.set(false);
    this.answer?.(picture);
    this.answer = undefined;
  }

  protected closed(): void {
    this.finish(this.result);
  }

  protected picked(input: HTMLInputElement): void {
    const files = [...(input.files ?? [])];
    // So that the same file can be picked again.
    input.value = '';
    this.take(files);
  }

  protected dropped(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.take([...(event.dataTransfer?.files ?? [])]);
  }

  protected keepPage(event: DragEvent): void {
    if (!this.open()) return;
    event.preventDefault();
    if (event.type === 'drop' && this.stage().at === 'choose' && !event.dataTransfer?.types.includes('Files')) {
      this.stage.set({ at: 'choose', problem: 'Only files can be dropped here.' });
    }
  }

  /** A held Enter repeats, and would press whatever comes under it, such as Cancel after "Try again". */
  protected pressOnce(event: Event): void {
    if ((event as KeyboardEvent).repeat) event.preventDefault();
  }

  protected retry(stage: Extract<Stage, { at: 'failed' }>, event: MouseEvent): void {
    this.swappedAt = event.timeStamp;
    void this.upload(stage.file, stage.sent);
  }

  protected chooseAnother(event: MouseEvent): void {
    this.swappedAt = event.timeStamp;
    this.go({ at: 'choose' });
  }

  protected submit(event: Event, { assetId, url }: Pick<ChosenPicture, 'assetId' | 'url'>): void {
    event.preventDefault();
    const alt = this.decorative() ? '' : this.alt().trim();
    if (!alt && !this.decorative()) {
      this.undescribed.set(true);
      this.host.querySelector<HTMLElement>('#picture-alt')?.focus();
      return;
    }
    this.close({ assetId, url, alt });
  }

  private take(files: File[]): void {
    if (files.length === 0) return;
    if (files.length > 1) return this.go({ at: 'choose', problem: 'Choose one picture at a time.' });
    const file = files[0]!;
    // The API checks the lower limit of an SVG only once the whole file has arrived. These are its words.
    const refused =
      file.type === 'image/svg+xml' && file.size > MAX_SVG_BYTES
        ? `Use an SVG of at most ${MAX_SVG_BYTES / 1024 / 1024} MB`
        : newPictureSchema.safeParse({ type: file.type, size: file.size }).error?.issues[0]?.message;
    if (refused) return this.go({ at: 'choose', problem: `“${file.name}” was not uploaded. ${refused}.` });
    void this.upload(file);
  }

  /** `sent`: the file is in storage already, and only has to be checked. */
  private async upload(file: File, sent?: string): Promise<void> {
    this.attempt?.abort();
    const { signal } = (this.attempt = new AbortController());
    const assets = this.current.apiPath('/assets');
    const { name } = file;
    const earlier = !!sent;
    try {
      if (!sent) {
        this.go({ at: 'sending', name, percent: 0 });
        sent = await this.uploads.send(assets, file, {
          signal,
          onProgress: (percent) => {
            if (!signal.aborted) this.stage.set({ at: 'sending', name, percent });
          },
        });
      }
      if (signal.aborted) return;
      this.go({ at: 'checking', name });
      const picture = await this.uploads.check(assets, sent);
      if (!signal.aborted) this.go({ at: 'describe', assetId: picture.id, url: sharpEnough(picture, this.width) });
    } catch (error) {
      if (signal.aborted) return;
      // The file itself was refused: sending it again would not help.
      if (error instanceof ApiFailure && (error.code === 'invalid_input' || error.code === 'too_large')) {
        this.go({ at: 'choose', problem: `“${name}” was not added. ${error.fields[0]?.message ?? error.message}` });
        return;
      }
      // Not found, for a file that was sent earlier: the API refused it and removed it, and that answer was lost. Sent
      // again at once, it is refused in words. Only once: the new attempt has no earlier file.
      if (earlier && error instanceof ApiFailure && error.code === 'not_found') return this.upload(file);
      // A conflict means that the file did not arrive after all.
      const arrived = error instanceof ApiFailure && (error.code === 'conflict' || error.code === 'not_found') ? undefined : sent;
      this.go({ at: 'failed', file, sent: arrived, problem: failureMessage(error) });
    }
  }

  /** What had the focus goes with the old stage, so it moves to what `data-focus` marks in the new one. */
  private go(stage: Stage): void {
    const moved = stage.at !== this.stage().at;
    this.stage.set(stage);
    if (moved) afterNextRender(() => this.host.querySelector<HTMLElement>('[data-focus]')?.focus(), { injector: this.injector });
  }
}
