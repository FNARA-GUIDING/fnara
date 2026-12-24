import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { ReleaseInfo, Releases } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { failureMessage } from '../core/api/api-failure';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { SAVE_TIMEOUT_MS } from '../guides/guide-editor';
import { pollDelay } from './release-poll';

/** The releases of the workspace. While one is being prepared it asks again, less often as time goes, and then stops. */
@Injectable()
export class ReleaseWatch {
  private readonly api = inject(Api);
  private readonly path = inject(CurrentWorkspace).apiPath('/releases');

  readonly releases = signal<Releases | undefined>(undefined);
  readonly problem = signal('');
  /** It gave up waiting. `refresh` starts again. */
  readonly stopped = signal(false);

  private timer?: ReturnType<typeof setTimeout>;
  /** Of the latest question: an older answer that comes later is dropped. */
  private asked = 0;
  private waited = 0;
  private waitingFor?: number;
  private gone = false;
  /** Still waiting for a release, but nobody looks at the tab. */
  private paused = false;

  constructor() {
    const shown = () => {
      if (!document.hidden && this.paused) void this.load();
      else if (document.hidden && this.timer !== undefined) this.pause();
    };
    document.addEventListener('visibilitychange', shown);
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      this.clear();
      document.removeEventListener('visibilitychange', shown);
    });
  }

  refresh(): Promise<void> {
    this.waited = 0;
    this.stopped.set(false);
    return this.load();
  }

  private clear(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private pause(): void {
    this.clear();
    this.paused = true;
  }

  private async load(): Promise<void> {
    this.clear();
    this.paused = false;
    const mine = ++this.asked;
    let failed = false;
    try {
      const releases = await this.api.get<Releases>(this.path, { timeout: SAVE_TIMEOUT_MS });
      if (mine !== this.asked || this.gone) return;
      this.releases.set(releases);
      this.problem.set('');
    } catch (error) {
      if (mine !== this.asked || this.gone) return;
      this.problem.set(failureMessage(error));
      failed = true;
    }
    this.schedule(this.releases()?.releases[0], failed);
  }

  /** `failed`: the last question got no list, so what is known can be old. It asks again. */
  private schedule(newest: ReleaseInfo | undefined, failed: boolean): void {
    if (newest?.number !== this.waitingFor) {
      this.waitingFor = newest?.number;
      this.waited = 0;
    }
    const pending = newest?.state === 'queued' || newest?.state === 'building' ? newest : undefined;
    if (!pending && !failed) return;
    const delay = pollDelay(pending ?? { state: 'building', error: null }, this.waited);
    if (delay === undefined) return this.stopped.set(true);
    // Only the time in which it really asks counts, so a tab that was away for long does not give up without asking.
    if (document.hidden) return this.pause();
    this.timer = setTimeout(() => {
      this.waited += delay;
      void this.load();
    }, delay);
  }
}
