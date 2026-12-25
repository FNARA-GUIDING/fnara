import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, linkedSignal, signal, viewChild } from '@angular/core';
import type { ReleaseInfo } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../core/api/api';
import { failureMessage } from '../core/api/api-failure';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { ago } from '../guides/ago';
import { SAVE_TIMEOUT_MS } from '../guides/guide-editor';
import { dateTime } from '../people/time';
import { Badge } from '../ui/badge/badge';
import { Callout } from '../ui/callout/callout';
import { Panel } from '../ui/panel/panel';
import { ReleaseWatch } from './release-watch';

const SHOWN = 5;

/** "On your website": the live release, the one on its way or that failed, and the latest ones. */
@Component({
  selector: 'app-website-releases',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, ButtonModule, Callout, Panel],
  templateUrl: './website-releases.html',
  host: { class: 'block min-w-0' },
})
export class WebsiteReleases {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  protected readonly watch = inject(ReleaseWatch);
  private readonly top = viewChild<ElementRef<HTMLElement>>('top');

  protected readonly ago = ago;
  protected readonly dateTime = dateTime;
  protected readonly retrying = signal(false);

  private readonly all = computed(() => this.watch.releases()?.releases ?? []);
  protected readonly live = computed(() => this.all().find(({ isLive }) => isLive));
  /** About the last press, so a newer release ends it. */
  protected readonly retryProblem = linkedSignal({
    // A `computed`, so that the same number in a new answer does not count.
    source: computed(() => this.all()[0]?.number),
    computation: () => '',
  });
  /** The newest one, when it is not there yet. */
  protected readonly pending = computed(() => this.newest((state) => state === 'queued' || state === 'building'));
  protected readonly failed = computed(() => this.newest((state) => state === 'failed'));
  protected readonly latest = computed(() => this.all().slice(0, SHOWN));
  /** Read out when it changes. */
  protected readonly news = computed(() => {
    const [pending, live] = [this.pending(), this.live()];
    if (pending) return `Release ${pending.number} is being prepared.`;
    return live ? `Release ${live.number} is live.` : '';
  });

  protected async retry(): Promise<void> {
    if (this.retrying()) return;
    this.retrying.set(true);
    this.retryProblem.set('');
    try {
      await this.api.post(this.current.apiPath('/releases'), undefined, { timeout: SAVE_TIMEOUT_MS });
      await this.watch.refresh();
    } catch (error) {
      this.retryProblem.set(failureMessage(error));
      // It may have been asked for all the same.
      void this.watch.refresh();
    } finally {
      this.retrying.set(false);
    }
  }

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const injector = inject(Injector);
    // A button goes when what it was for is over, also without a press. The one that had the focus leaves it behind.
    effect(() => {
      this.watch.problem();
      this.watch.stopped();
      this.failed();
      // Still as before the change: the page is drawn after this.
      if (!host.contains(document.activeElement)) return;
      afterNextRender(
        () => {
          if (document.activeElement === document.body) this.top()?.nativeElement.focus();
        },
        { injector },
      );
    });
  }

  private newest(is: (state: ReleaseInfo['state']) => boolean): ReleaseInfo | undefined {
    const [newest] = this.all();
    return newest && is(newest.state) ? newest : undefined;
  }
}
