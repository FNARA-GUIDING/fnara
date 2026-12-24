import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { Guide, GuideSummary } from '@fnara/contracts';
import { Api } from '../core/api/api';
import { failureMessage } from '../core/api/api-failure';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { Confirm } from '../ui/confirm/confirm';
import type { MenuEntry } from '../ui/menu/menu';
import { Toasts } from '../ui/toasts/toasts';

/** The page that offers the actions. */
export interface ActionsHost {
  /** Before the server acts on the draft. False when something could not be saved. */
  saveFirst(): Promise<boolean>;
  /** Without the guide: ask the server again. */
  changed(guide?: Guide): void;
  deleted(): void;
  duplicated(copy: Guide): void;
}

export type ActionDialog = { kind: 'rename' | 'move' | 'publish'; guide: GuideSummary };

/** What can be done with a guide, from its row in the list and from its page. `<app-guide-dialogs />` shows the dialogs. */
@Injectable()
export class GuideActions {
  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private readonly router = inject(Router);
  private readonly current = inject(CurrentWorkspace);

  readonly dialog = signal<ActionDialog | null>(null);
  host!: ActionsHost;

  /** Opens the publish dialog, once the server has everything that was typed. */
  async publish(guide: () => GuideSummary): Promise<void> {
    if (!(await this.host.saveFirst())) return this.notSaved();
    this.dialog.set({ kind: 'publish', guide: guide() });
  }

  /** `inList` adds what the page of a guide already has. */
  menu(guide: GuideSummary, { inList = false } = {}): MenuEntry[][] {
    const { stage } = guide;
    const open = (page: string) => () => void this.router.navigateByUrl(this.current.url(page));
    const show = (kind: 'rename' | 'move') => () => this.dialog.set({ kind, guide });
    const publishable = stage === 'draft' || guide.hasUnpublishedChanges;
    const entry = (label: string, icon: MenuEntry['icon'], run: () => void): MenuEntry => ({ label, icon, run });
    return [
      inList ? [entry('Edit', 'edit', open(`guides/${guide.id}`)), entry('See results', 'chart', open(`guides/${guide.id}/results`))] : [],
      [
        ...(inList && stage !== 'archived' && publishable ? [entry(stage === 'draft' ? 'Publish' : 'Publish changes', 'flag', () => void this.publish(() => guide))] : []),
        ...(stage === 'published' ? [entry('Pause', 'pause', () => void this.pause(guide))] : []),
        ...(stage === 'paused' ? [entry('Resume', 'play', () => void this.resume(guide))] : []),
        ...(inList ? [entry('Rename', 'edit', show('rename'))] : []),
        entry('Duplicate', 'copy', () => void this.duplicate(guide)),
        entry('Move to folder', 'folder', show('move')),
        stage === 'archived' ? entry('Restore', 'history', () => void this.unarchive(guide)) : entry('Archive', 'archive', () => void this.archive(guide)),
      ],
      [{ ...entry('Delete', 'trash', () => void this.delete(guide)), danger: true }],
    ].filter((group) => group.length > 0);
  }

  async pause(guide: GuideSummary): Promise<void> {
    const yes = await this.confirm.ask({
      title: `Pause “${guide.name}”?`,
      text: 'It leaves your site within a minute. You can resume it at any time.',
      action: 'Pause guide',
    });
    if (!yes) return;
    await this.run(async () => {
      this.changed(await this.post(guide, 'pause'));
      this.toasts.show('Guide paused. It leaves your site within a minute.', () => void this.resume(guide));
    });
  }

  async resume(guide: GuideSummary): Promise<void> {
    await this.run(async () => {
      this.changed(await this.post(guide, 'resume'));
      this.toasts.show('Guide resumed. It is back on your site within a minute.');
    });
  }

  async archive(guide: GuideSummary): Promise<void> {
    await this.run(async () => {
      this.changed(await this.post(guide, 'archive'));
      this.toasts.show('Guide archived', () =>
        void this.run(async () => {
          let back = await this.post(guide, 'unarchive');
          if (guide.stage === 'published') back = await this.post(guide, 'resume');
          this.changed(back);
        }),
      );
    });
  }

  async unarchive(guide: GuideSummary): Promise<void> {
    await this.run(async () => {
      const back = await this.post(guide, 'unarchive');
      this.changed(back);
      this.toasts.show(back.stage === 'paused' ? 'Guide restored. It is paused.' : 'Guide restored as a draft');
    });
  }

  async duplicate(guide: GuideSummary): Promise<void> {
    if (!(await this.host.saveFirst())) return this.notSaved();
    await this.run(async () => {
      const copy = await this.post(guide, 'duplicate');
      this.host.duplicated(copy);
      this.toasts.show('Guide duplicated as a draft', () =>
        void this.run(async () => {
          await this.api.delete(this.path(copy.id));
          this.host.deleted();
        }),
      );
    });
  }

  async delete(guide: GuideSummary): Promise<void> {
    const yes = await this.confirm.ask({
      title: `Delete “${guide.name}”?`,
      text: 'Its results are deleted too. It cannot be undone. To hide a guide and keep its numbers, archive it instead.',
      action: 'Delete guide',
      danger: true,
    });
    if (!yes) return;
    await this.run(async () => {
      await this.api.delete(this.path(guide.id));
      this.current.waiting.reload();
      this.host.deleted();
      this.toasts.show('Guide deleted');
    });
  }

  private changed(guide: Guide): void {
    this.current.waiting.reload();
    this.host.changed(guide);
  }

  private path(id: string): string {
    return this.current.apiPath(`/guides/${id}`);
  }

  private post(guide: GuideSummary, action: string): Promise<Guide> {
    return this.api.post<Guide>(`${this.path(guide.id)}/${action}`);
  }

  private notSaved(): void {
    this.toasts.show('Your changes are not saved yet. Try again in a moment.');
  }

  private async run(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }
}
