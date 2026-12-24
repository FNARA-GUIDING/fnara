import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal, viewChild } from '@angular/core';
import type { Folder, Guide } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Dialog } from '../../ui/dialog/dialog';
import { LoadState } from '../../ui/load-state/load-state';
import { Toasts } from '../../ui/toasts/toasts';
import { GuideActions } from '../guide-actions';
import { PublishGuide } from '../publish-guide/publish-guide';

/** The dialogs of `GuideActions`: rename, move and publish. */
@Component({
  selector: 'app-guide-dialogs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Dialog, InputTextModule, LoadState, PublishGuide],
  templateUrl: './guide-dialogs.html',
})
export class GuideDialogs {
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  protected readonly actions = inject(GuideActions);
  private readonly dialog = viewChild(Dialog);

  protected readonly open = this.actions.dialog;
  protected readonly name = linkedSignal(() => this.open()?.guide.name ?? '');
  /** Empty: no folder. */
  protected readonly folder = linkedSignal(() => this.open()?.guide.folderId ?? '');
  protected readonly failure = linkedSignal({ source: this.open, computation: () => '' });
  protected readonly busy = signal(false);
  protected readonly folders = resource({
    params: () => (this.open()?.kind === 'move' ? true : undefined),
    loader: ({ abortSignal }) => this.api.get<Folder[]>(this.current.apiPath('/folders'), { signal: abortSignal }),
  });
  protected readonly ready = computed(() => this.open()?.kind !== 'rename' || !!this.name().trim());

  protected close(): void {
    this.dialog()?.close();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const { kind, guide } = this.open()!;
    if (!this.ready()) return;
    this.busy.set(true);
    try {
      const change = kind === 'rename' ? { name: this.name().trim() } : { folderId: this.folder() || null };
      const path = this.current.apiPath(`/guides/${guide.id}`);
      const changed = await this.api.patch<Guide>(path, change);
      this.close();
      this.actions.host.changed(changed);
      if (kind === 'move') {
        this.toasts.show('Guide moved', () =>
          void this.api
            .patch<Guide>(path, { folderId: guide.folderId })
            .then((back) => this.actions.host.changed(back))
            .catch((error: unknown) => this.toasts.show(failureMessage(error))),
        );
      }
    } catch (error) {
      this.failure.set(failureMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
