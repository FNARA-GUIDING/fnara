import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import type { NewProjectKey, ProjectKey, ProjectKeyKind } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { Callout } from '../../ui/callout/callout';
import { Dialog } from '../../ui/dialog/dialog';
import { whatStops } from './key-consequences';

/** Asks how long the old key keeps working, and replaces it. */
@Component({
  selector: 'app-replace-key',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, Dialog],
  templateUrl: './replace-key.html',
})
export class ReplaceKey {
  readonly kind = input.required<ProjectKeyKind>();
  /** `/v1/projects/…/keys` */
  readonly path = input.required<string>();
  readonly replaced = output<ProjectKey>();
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly dialog = viewChild.required(Dialog);
  protected readonly choices = [
    { days: 0, label: 'Stop it now' },
    { days: 1, label: '1 day' },
    { days: 7, label: '7 days' },
    { days: 30, label: '30 days' },
    { days: 90, label: '90 days' },
  ];
  protected readonly days = signal(7);
  protected readonly saving = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly heading = computed(() => (this.kind() === 'public' ? 'Replace the public key' : 'Replace the signing secret'));
  protected readonly consequence = computed(() => whatStops(this.kind(), this.days()));

  protected async replace(): Promise<void> {
    if (this.saving()) return;
    this.problem.set(null);
    this.saving.set(true);
    try {
      const key = await this.api.post<ProjectKey>(this.path(), { kind: this.kind(), keepOldForDays: this.days() } satisfies NewProjectKey);
      this.replaced.emit(key);
      this.dialog().close();
    } catch (error) {
      this.problem.set(failureMessage(error));
      this.saving.set(false);
    }
  }
}
