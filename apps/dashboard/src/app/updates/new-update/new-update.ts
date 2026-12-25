import { ChangeDetectionStrategy, Component, inject, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import type { Update } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Dialog } from '../../ui/dialog/dialog';

@Component({
  selector: 'app-new-update',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Dialog, InputTextModule],
  templateUrl: './new-update.html',
})
export class NewUpdate {
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly current = inject(CurrentWorkspace);
  private readonly dialog = viewChild.required(Dialog);

  protected readonly title = signal('');
  protected readonly busy = signal(false);
  protected readonly failure = signal('');

  protected close(): void {
    this.dialog().close();
  }

  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.title().trim()) return;
    this.busy.set(true);
    this.failure.set('');
    try {
      const update = await this.api.post<Update>(this.current.apiPath('/updates'), { title: this.title().trim() });
      this.close();
      await this.router.navigateByUrl(this.current.url(`updates/${update.id}`));
    } catch (error) {
      this.failure.set(failureMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
