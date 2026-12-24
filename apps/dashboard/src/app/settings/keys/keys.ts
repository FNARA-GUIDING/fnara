import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import type { NewProjectKey, ProjectKey, ProjectKeyKind } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Callout } from '../../ui/callout/callout';
import { Confirm } from '../../ui/confirm/confirm';
import { CopyField } from '../../ui/copy-field/copy-field';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';
import { ReplaceKey } from '../replace-key/replace-key';

/** The public key and the signing secret. Editors see the public key, because the snippet needs it. */
@Component({
  selector: 'app-key-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, CopyField, DatePipe, LoadState, Panel, ReplaceKey],
  templateUrl: './keys.html',
  host: { class: 'contents' },
})
export class KeySettings {
  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  protected readonly current = inject(CurrentWorkspace);

  protected readonly path = this.current.apiPath('/keys');
  protected readonly keys = resource({ loader: ({ abortSignal }) => this.api.get<ProjectKey[]>(this.path, { signal: abortSignal }) });
  private readonly all = computed(() => (this.keys.hasValue() ? this.keys.value()! : []));
  protected readonly publicKey = computed(() => this.all().find((key) => key.kind === 'public' && !key.validUntil));
  protected readonly secret = computed(() => this.all().find((key) => key.kind === 'signing' && !key.validUntil));
  /** Replaced, but they still work for a while. */
  protected readonly oldPublicKeys = computed(() => this.all().filter((key) => key.kind === 'public' && key.validUntil));
  protected readonly oldSecrets = computed(() => this.all().filter((key) => key.kind === 'signing' && key.validUntil));

  /** Only the answer that makes it has it, so it is gone when this page is. */
  protected readonly newSecret = signal<string | null>(null);
  protected readonly replacing = signal<ProjectKeyKind | null>(null);
  protected readonly creating = signal(false);
  protected readonly problem = signal<string | null>(null);

  protected async createSecret(): Promise<void> {
    if (this.creating()) return;
    const agreed = await this.confirm.ask({
      title: 'Make a signing secret?',
      text:
        'From then on, everyone you identify needs a hash that your server makes with this secret. Without the hash, we store nothing about them.\n\n' +
        'Get your server ready first. You can replace the secret later, but not go back to working without one.',
      action: 'Make secret',
    });
    if (!agreed) return;
    this.problem.set(null);
    this.creating.set(true);
    try {
      this.show(await this.api.post<ProjectKey>(this.path, { kind: 'signing', keepOldForDays: 0 } satisfies NewProjectKey));
    } catch (error) {
      this.problem.set(failureMessage(error));
    } finally {
      this.creating.set(false);
    }
  }

  protected show(key: ProjectKey): void {
    if (key.kind === 'signing') this.newSecret.set(key.value);
    this.toasts.show(key.kind === 'signing' ? 'The new secret is ready' : 'The new key is ready');
    this.keys.reload();
  }
}
