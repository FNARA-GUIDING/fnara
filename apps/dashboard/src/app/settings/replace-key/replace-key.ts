import { ChangeDetectionStrategy, Component, computed, input, output, signal, viewChild } from '@angular/core';
import type { NewProjectKey, ProjectKeyKind } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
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
  /** Makes the new key, and gives what went wrong. It goes on when this dialog is closed. */
  readonly make = input.required<(key: NewProjectKey) => Promise<string | null>>();
  readonly closed = output<void>();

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
    const problem = await this.make()({ kind: this.kind(), keepOldForDays: this.days() });
    if (!problem) return this.dialog().close();
    this.problem.set(problem);
    this.saving.set(false);
  }
}
