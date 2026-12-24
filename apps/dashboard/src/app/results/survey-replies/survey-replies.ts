import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SurveyReplies } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { download } from '../../core/download';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { dateTime } from '../../people/time';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';

/** What each person answered, newest first, whatever the period is. */
@Component({
  selector: 'app-survey-replies',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, LoadState, Panel, RouterLink],
  templateUrl: './survey-replies.html',
  host: { class: 'block min-w-0' },
})
export class SurveyRepliesList {
  readonly guideId = input.required<string>();

  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  protected readonly current = inject(CurrentWorkspace);
  protected readonly dateTime = dateTime;

  private readonly path = computed(() => this.current.apiPath(`/guides/${this.guideId()}/replies`));
  protected readonly first = resource({
    params: () => this.path(),
    loader: ({ params: path, abortSignal }) => this.api.get<SurveyReplies>(path, { signal: abortSignal }),
  });
  /** The first page, and those that were added to it. */
  protected readonly shown = linkedSignal(() => (this.first.hasValue() ? this.first.value() : undefined));
  protected readonly loadingMore = signal(false);
  protected readonly exporting = signal(false);

  protected async more(): Promise<void> {
    const before = this.shown();
    if (!before?.next || this.loadingMore()) return;
    this.loadingMore.set(true);
    try {
      const { replies, next } = await this.api.get<SurveyReplies>(this.path(), { query: { after: before.next } });
      this.shown.set({ replies: [...before.replies, ...replies], next });
    } catch (error) {
      this.toasts.show(failureMessage(error));
    } finally {
      this.loadingMore.set(false);
    }
  }

  protected async export(): Promise<void> {
    if (this.exporting()) return;
    this.exporting.set(true);
    try {
      download(await this.api.get<Blob>(`${this.path()}.csv`), 'replies.csv');
    } catch (error) {
      this.toasts.show(failureMessage(error));
    } finally {
      this.exporting.set(false);
    }
  }
}
