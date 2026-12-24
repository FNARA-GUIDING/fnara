import { ChangeDetectionStrategy, Component, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import type { FlowType, Folder, Guide } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Dialog } from '../../ui/dialog/dialog';
import { IconTile } from '../../ui/icon/icon-tile';
import { Toasts } from '../../ui/toasts/toasts';
import { GUIDE_TYPES } from '../guide-types';

@Component({
  selector: 'app-new-guide',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Dialog, IconTile, InputTextModule],
  templateUrl: './new-guide.html',
})
export class NewGuide {
  readonly folders = input<Folder[]>([]);
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly dialog = viewChild.required(Dialog);

  protected readonly types = Object.entries(GUIDE_TYPES) as [FlowType, (typeof GUIDE_TYPES)[FlowType]][];
  protected readonly type = signal<FlowType>('tour');
  protected readonly name = signal('');
  protected readonly folder = signal('');
  protected readonly busy = signal(false);
  protected readonly failure = signal('');

  protected close(): void {
    this.dialog().close();
  }

  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.busy.set(true);
    this.failure.set('');
    const type = this.type();
    try {
      const guide = await this.api.post<Guide>(this.current.apiPath('/guides'), {
        type,
        name: this.name().trim() || `Untitled ${GUIDE_TYPES[type].label.toLowerCase()}`,
        folderId: this.folder() || null,
      });
      this.close();
      await this.router.navigateByUrl(this.current.url(`guides/${guide.id}`));
      this.toasts.show('Guide created as a draft');
    } catch (error) {
      this.failure.set(failureMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
