import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, resource, signal } from '@angular/core';
import type { NewProjectKey, ProjectKey, ProjectKeyKind } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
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
  host: { class: 'contents', '(window:beforeunload)': 'warn($event)' },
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
  protected readonly copied = signal(false);
  /** What is being made now. */
  protected readonly making = signal<ProjectKeyKind | null>(null);
  protected readonly problem = signal<string | null>(null);

  protected async createSecret(): Promise<void> {
    if (this.making()) return;
    const agreed = await this.confirm.ask({
      title: 'Make a signing secret?',
      text:
        'From then on, everyone you identify needs a hash that your server makes with this secret. Without the hash, we store nothing about them.\n\n' +
        'Get your server ready first. You can replace the secret later, but not go back to working without one.',
      action: 'Make secret',
    });
    if (!agreed) return;
    const failure = await this.make({ kind: 'signing', keepOldForDays: 0 });
    if (failure) this.problem.set(failure);
  }

  /**
   * Makes a key, and gives what went wrong. This page does it and not the dialog, which can be closed before the answer
   * comes: a secret that nobody saw is in use all the same.
   */
  protected readonly make = async (key: NewProjectKey): Promise<string | null> => {
    if (this.making()) return null;
    this.problem.set(null);
    this.making.set(key.kind);
    try {
      const { kind, value } = await this.api.post<ProjectKey>(this.path, key);
      if (kind === 'signing') {
        this.newSecret.set(value);
        this.copied.set(false);
      }
      this.toasts.show(kind === 'signing' ? 'The new secret is ready' : 'The new key is ready');
      return null;
    } catch (error) {
      const message =
        failureMessage(error) +
        (error instanceof ApiFailure && error.code === 'unreachable' ? ' It may have been made anyway: look below at what is in use, before you try again.' : '');
      if (!this.replacing()) this.problem.set(message);
      return message;
    } finally {
      this.making.set(null);
      // Also after a failure: the key can be made, and only the answer lost.
      this.keys.reload();
    }
  };

  /** The route asks this. */
  async canLeave(): Promise<boolean> {
    if (!this.wouldLoseSecret()) return true;
    return this.confirm.ask({
      title: 'Leave without the new secret?',
      text: 'We show it only once. Without it your server cannot make hashes, and you have to replace the secret again.',
      action: 'Leave page',
      danger: true,
    });
  }

  /** Like `canLeave`, for closing and reloading. */
  protected warn(event: Event): void {
    if (this.wouldLoseSecret()) event.preventDefault();
  }

  private wouldLoseSecret(): boolean {
    return this.making() === 'signing' || (this.newSecret() !== null && !this.copied());
  }
}
