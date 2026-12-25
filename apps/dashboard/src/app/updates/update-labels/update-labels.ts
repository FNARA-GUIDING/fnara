import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, inject, output, resource, signal, viewChild } from '@angular/core';
import type { SaveUpdateLabel, UpdateLabel } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { SAVE_TIMEOUT_MS } from '../../guides/guide-editor';
import { NEW_LABEL_COLOR } from '../../../theme/guide-colors';
import { Confirm } from '../../ui/confirm/confirm';
import { Dialog } from '../../ui/dialog/dialog';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { Toasts } from '../../ui/toasts/toasts';

const LIMIT = { timeout: SAVE_TIMEOUT_MS };

/** Adds, changes and deletes the labels of updates. */
@Component({
  selector: 'app-update-labels',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Dialog, Icon, InputTextModule, LoadState],
  templateUrl: './update-labels.html',
})
export class UpdateLabels {
  /** After the last change went through, or failed. */
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required(Dialog);
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  protected readonly failure = signal('');
  /** One after the other: the second change of a label must not arrive before the first. */
  private last: Promise<boolean> = Promise.resolve(true);
  private dismissed = false;
  protected readonly labels = resource({
    loader: ({ abortSignal }) => this.api.get<UpdateLabel[]>(this.current.apiPath('/update-labels'), { signal: abortSignal }),
  });

  /** What was just typed goes first, and the dialog stays when it is refused. */
  protected async close(): Promise<void> {
    if ((await this.last) && !this.dismissed) this.dialog().close();
  }

  protected async dialogClosed(): Promise<void> {
    this.dismissed = true;
    await this.last;
    this.closed.emit();
  }

  protected add(): Promise<void> {
    return this.run(async () => {
      const taken = new Set((this.labels.value() ?? []).map(({ text }) => text));
      let text = 'New label';
      for (let number = 2; taken.has(text); number++) text = `New label ${number}`;
      const label = await this.api.post<UpdateLabel>(this.current.apiPath('/update-labels'), { text, color: NEW_LABEL_COLOR }, LIMIT);
      if (this.dismissed) return;
      this.labels.update((labels) => [...(labels ?? []), label]);
      afterNextRender(() => this.list()?.nativeElement.querySelector<HTMLInputElement>(`#label-${label.id}`)?.select(), { injector: this.injector });
    });
  }

  protected rename(label: UpdateLabel, input: HTMLInputElement): void {
    const text = input.value.trim();
    if (text) void this.save(label.id, { text });
    else input.value = label.text;
  }

  protected save(id: string, change: Partial<SaveUpdateLabel>): Promise<void> {
    return this.run(async () => {
      const { text, color } = this.labels.value()!.find((label) => label.id === id)!;
      const saved = await this.api.patch<UpdateLabel>(this.current.apiPath(`/update-labels/${id}`), { text, color, ...change }, LIMIT);
      this.labels.update((labels) => labels?.map((label) => (label.id === id ? saved : label)));
    });
  }

  protected async delete({ id, text }: UpdateLabel): Promise<void> {
    const yes = await this.confirm.ask({ title: `Delete “${text}”?`, text: 'Updates that have it lose it, also the ones people see now.', action: 'Delete label', danger: true });
    if (!yes) return;
    await this.run(async () => {
      await this.api.delete(this.current.apiPath(`/update-labels/${id}`), undefined, LIMIT);
      this.labels.update((labels) => labels?.filter((label) => label.id !== id));
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.last = this.last.then(async () => {
      this.failure.set('');
      try {
        await action();
        return true;
      } catch (error) {
        this.failure.set(failureMessage(error));
        // Nobody would see it in the closed dialog.
        if (this.dismissed) this.toasts.show(failureMessage(error));
        return false;
      }
    });
    await this.last;
  }
}
