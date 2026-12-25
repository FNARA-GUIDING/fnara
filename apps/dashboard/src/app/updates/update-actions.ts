import { Injectable, inject, signal } from '@angular/core';
import type { Update, UpdateSummary } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { failureMessage } from '../core/api/api-failure';
import { AuthService } from '../core/auth/auth.service';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { forgetUnsaved } from '../guides/guide-editor';
import { Confirm } from '../ui/confirm/confirm';
import type { MenuEntry } from '../ui/menu/menu';
import { Toasts } from '../ui/toasts/toasts';
import { titleOf } from './update-status';

/** The page that offers the actions. */
export interface UpdateActionsHost {
  /** Before the update is published. False when something is not saved: the page then says what to do. */
  saveFirst(update: UpdateSummary): Promise<boolean>;
  changed(update: Update): void;
  deleted(id: string): void;
}

/** What can be done with an update, from its row in the list and from its page. */
@Injectable()
export class UpdateActions {
  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly account = inject(AuthService).account()?.id;

  /** The page shows the publish dialog for it. */
  readonly publishing = signal<UpdateSummary | null>(null);
  host!: UpdateActionsHost;

  async publish(update: () => UpdateSummary): Promise<void> {
    if (await this.host.saveFirst(update())) this.publishing.set(update());
  }

  menu(update: UpdateSummary): MenuEntry[][] {
    const { stage } = update;
    const entry = (label: string, icon: MenuEntry['icon'], run: () => Promise<void>): MenuEntry => ({ label, icon, run: () => void run() });
    return [
      [
        ...(stage === 'published' || stage === 'paused' ? [entry('Unpublish', 'pause', () => this.unpublish(update))] : []),
        stage === 'archived' ? entry('Restore', 'history', () => this.unarchive(update)) : entry('Archive', 'archive', () => this.archive(update)),
      ],
      [{ ...entry('Delete', 'trash', () => this.delete(update)), danger: true }],
    ];
  }

  async unpublish(update: UpdateSummary): Promise<void> {
    const yes = await this.confirm.ask({
      title: `Unpublish “${titleOf(update.title)}”?`,
      text: 'People stop seeing it within a minute. It becomes a draft that you can publish again.',
      action: 'Unpublish update',
    });
    if (yes) await this.change(update, 'unpublish', 'Update unpublished. It is a draft again.');
  }

  archive(update: UpdateSummary): Promise<void> {
    return this.change(update, 'archive', update.stage === 'published' ? 'Update archived. People stop seeing it within a minute.' : 'Update archived');
  }

  unarchive(update: UpdateSummary): Promise<void> {
    return this.change(update, 'unarchive', 'Update restored. People do not see it yet.');
  }

  resume(update: UpdateSummary): Promise<void> {
    return this.change(update, 'resume', 'Update is live again within a minute.');
  }

  async delete(update: UpdateSummary): Promise<void> {
    const yes = await this.confirm.ask({
      title: `Delete “${titleOf(update.title)}”?`,
      text: 'Its reactions and its history are deleted too. It cannot be undone. To only hide it, archive it instead.',
      action: 'Delete update',
      danger: true,
    });
    if (!yes) return;
    await this.run(async () => {
      await this.api.delete(this.path(update));
      forgetUnsaved(this.account, update.id);
      this.current.waiting.reload();
      this.host.deleted(update.id);
      this.toasts.show('Update deleted');
    });
  }

  private change(update: UpdateSummary, action: string, done: string): Promise<void> {
    return this.run(async () => {
      this.host.changed(await this.api.post<Update>(`${this.path(update)}/${action}`));
      this.current.waiting.reload();
      this.toasts.show(done);
    });
  }

  private path({ id }: UpdateSummary): string {
    return this.current.apiPath(`/updates/${id}`);
  }

  private async run(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }
}
