import { ChangeDetectionStrategy, Component, computed, inject, input, output, resource, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { FlowType, GuideChanges, GuideSummary, ItemProblems, PublishResult } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { StatusBadge } from '../../ui/badge/status-badge';
import { Callout } from '../../ui/callout/callout';
import { Dialog } from '../../ui/dialog/dialog';
import { IconTile } from '../../ui/icon/icon-tile';
import { LoadState } from '../../ui/load-state/load-state';
import { Toasts } from '../../ui/toasts/toasts';
import { dateAndZone } from '../audience/local-time';
import { statusOf } from '../guide-status';
import { GUIDE_TYPES } from '../guide-types';

/** A guide or an update, as the dialog shows it. */
export interface ToPublish extends Pick<GuideSummary, 'id' | 'name' | 'stage' | 'startsAt' | 'hasUnpublishedChanges'> {
  /** Only guides have one. */
  type?: FlowType;
}

/** Says what publishing this guide or update would change, and what stands in the way, before it does it. */
@Component({
  selector: 'app-publish-guide',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, Dialog, IconTile, LoadState, RouterLink, StatusBadge],
  templateUrl: './publish-guide.html',
})
export class PublishGuide {
  readonly guide = input.required<ToPublish>();
  readonly closed = output<void>();
  readonly published = output<void>();

  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  protected readonly current = inject(CurrentWorkspace);
  private readonly dialog = viewChild.required(Dialog);

  protected readonly kind = computed(() => (this.guide().type ? 'guide' : 'update'));
  protected readonly icon = computed(() => GUIDE_TYPES[this.guide().type!]?.icon ?? 'megaphone');
  protected readonly status = computed(() => statusOf(this.guide()));
  protected readonly action = computed(() => (this.guide().stage === 'draft' ? `Publish ${this.kind()}` : 'Publish changes'));
  protected readonly busy = signal(false);
  protected readonly failure = signal('');
  /** What the last try to publish found, which can be more than the check did. */
  private readonly refused = signal<ItemProblems[]>([]);

  protected readonly preview = resource({
    params: () => this.guide().id,
    loader: async ({ params: id, abortSignal }) => {
      const [{ changes }, check] = await Promise.all([
        this.api.get<GuideChanges>(this.current.apiPath(`/${this.kind()}s/${id}/changes`), { signal: abortSignal }),
        this.api.post<PublishResult>(this.current.apiPath('/publish/check'), { itemIds: [id] }),
      ]);
      return { changes, problems: check.items };
    },
  });
  protected readonly problems = computed(() => (this.refused().length ? this.refused() : this.preview.hasValue() ? this.preview.value().problems : []));

  protected close(): void {
    this.dialog().close();
  }

  protected async publish(): Promise<void> {
    this.busy.set(true);
    this.failure.set('');
    try {
      const { items } = await this.api.post<PublishResult>(this.current.apiPath('/publish'), { itemIds: [this.guide().id] });
      this.refused.set(items);
      if (items.length) return;
      this.close();
      this.current.waiting.reload();
      this.published.emit();
      const { startsAt } = this.guide();
      const isLater = this.kind() === 'update' && !!startsAt && Date.parse(startsAt) > Date.now();
      this.toasts.show(this.kind() === 'guide' ? 'Guide published. It reaches your site within a minute.' : `Update published. People see it ${isLater ? `on ${dateAndZone(startsAt)}` : 'within a minute'}.`);
    } catch (error) {
      this.failure.set(failureMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
