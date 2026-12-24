import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, inject, output, resource, signal, viewChild } from '@angular/core';
import type { Folder } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Confirm } from '../../ui/confirm/confirm';
import { Dialog } from '../../ui/dialog/dialog';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { Toasts } from '../../ui/toasts/toasts';
import { SAVE_TIMEOUT_MS } from '../guide-editor';

/** Adds, renames and deletes folders. */
@Component({
  selector: 'app-folders',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Dialog, Icon, InputTextModule, LoadState],
  templateUrl: './folders.html',
})
export class Folders {
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required(Dialog);
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  protected readonly failure = signal('');
  /** The renames under way. False when one of them did not work. */
  private renaming?: Promise<boolean>;
  private dismissed = false;
  protected readonly folders = resource({
    loader: ({ abortSignal }) => this.api.get<Folder[]>(this.current.apiPath('/folders'), { signal: abortSignal }),
  });

  /** Done. A name that was just typed goes first, and the dialog stays when it is refused. */
  protected async close(): Promise<void> {
    if (this.renaming && !(await this.renaming)) return;
    this.dialog().close();
  }

  /** The list behind reloads now, so the renames have to be through. */
  protected async dialogClosed(): Promise<void> {
    this.dismissed = true;
    await this.renaming;
    this.closed.emit();
  }

  protected async add(): Promise<void> {
    const taken = new Set((this.folders.value() ?? []).map(({ name }) => name));
    let name = 'New folder';
    for (let number = 2; taken.has(name); number++) name = `New folder ${number}`;
    await this.run(async () => {
      const folder = await this.api.post<Folder>(this.current.apiPath('/folders'), { name });
      // At the end, so it does not jump while it gets its name.
      this.folders.update((folders) => [...(folders ?? []), folder]);
      afterNextRender(() => this.list()?.nativeElement.querySelector<HTMLInputElement>(`#folder-${folder.id}`)?.select(), { injector: this.injector });
    });
  }

  protected async rename(folder: Folder, input: HTMLInputElement): Promise<void> {
    const name = input.value.trim();
    if (!name) input.value = folder.name;
    if (!name || name === folder.name) return;
    const sent = this.run(async () => {
      const renamed = await this.api.patch<Folder>(this.current.apiPath(`/folders/${folder.id}`), { name }, { timeout: SAVE_TIMEOUT_MS });
      this.folders.update((folders) => folders?.map((entry) => (entry.id === renamed.id ? renamed : entry)));
    });
    const renaming = Promise.all([this.renaming ?? true, sent]).then((all) => all.every(Boolean));
    this.renaming = renaming;
    await renaming;
    if (this.renaming === renaming) this.renaming = undefined;
  }

  protected async delete(folder: Folder): Promise<void> {
    const yes = await this.confirm.ask({ title: `Delete “${folder.name}”?`, text: 'Its guides stay in the list, outside any folder.', action: 'Delete folder', danger: true });
    if (!yes) return;
    await this.run(async () => {
      await this.api.delete(this.current.apiPath(`/folders/${folder.id}`));
      this.folders.update((folders) => folders?.filter(({ id }) => id !== folder.id));
      this.toasts.show('Folder deleted. Its guides are still in the list.');
    });
  }

  private async run(action: () => Promise<void>): Promise<boolean> {
    this.failure.set('');
    try {
      await action();
      return true;
    } catch (error) {
      this.failure.set(failureMessage(error));
      // Closed by now: nobody would see it in the dialog.
      if (this.dismissed) this.toasts.show(failureMessage(error));
      return false;
    }
  }
}
