import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, output, resource, signal, viewChild } from '@angular/core';
import type { UpdatesPageSettings } from '@fnara/contracts';
import { updatesPageSlugSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { environment } from '../../../environments/environment';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Callout } from '../../ui/callout/callout';
import { CopyField } from '../../ui/copy-field/copy-field';
import { Dialog } from '../../ui/dialog/dialog';
import { LoadState } from '../../ui/load-state/load-state';
import { Toasts } from '../../ui/toasts/toasts';
import { slugFrom } from './slug';

/** Turns the public page on or off, and gives it an address and a title. */
@Component({
  selector: 'app-page-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, CopyField, Dialog, InputTextModule, LoadState],
  templateUrl: './page-settings.html',
})
export class PageSettings {
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  private readonly current = inject(CurrentWorkspace);
  private readonly dialog = viewChild.required(Dialog);
  private readonly path = this.current.apiPath('/updates-page');

  protected readonly settings = resource({
    loader: ({ abortSignal }) => this.api.get<UpdatesPageSettings>(this.path, { signal: abortSignal }),
  });
  private readonly saved = computed(() => (this.settings.hasValue() ? this.settings.value() : undefined));
  protected readonly enabled = linkedSignal(() => this.saved()?.enabled ?? false);
  protected readonly title = linkedSignal(() => this.saved()?.title ?? '');
  protected readonly slug = linkedSignal(() => this.saved() && (this.saved()!.slug ?? slugFrom(this.current.workspace()?.name ?? '')));

  /** What comes before the address. */
  protected readonly base = `${location.origin}/updates/`;
  protected readonly slugProblem = computed(() => (updatesPageSlugSchema.safeParse(this.slug()).success ? '' : 'Use 3 to 64 lowercase letters, digits and single dashes.'));
  protected readonly ready = computed(() => !this.slugProblem() && !!this.title().trim());
  /** The page is on now, at this address. */
  protected readonly live = computed(() => {
    const saved = this.saved();
    return saved?.enabled && saved.slug ? { page: this.base + saved.slug, feed: `${environment.apiUrl}/v1/updates-pages/${saved.slug}/feed.xml` } : null;
  });
  protected readonly breaks = computed(() => {
    if (!this.live()) return '';
    if (!this.enabled()) return 'The page and its feed are gone within a minute. People who open a link to it read that it does not exist.';
    return this.slug() === this.saved()!.slug ? '' : 'Links to the old address stop working, and so do feeds that people follow.';
  });
  protected readonly busy = signal(false);
  protected readonly failure = signal('');

  protected close(): void {
    this.dialog().close();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.ready()) return;
    this.busy.set(true);
    this.failure.set('');
    try {
      const wasOn = !!this.live();
      const { enabled } = await this.api.put<UpdatesPageSettings>(this.path, { slug: this.slug(), title: this.title().trim(), enabled: this.enabled() });
      this.close();
      this.toasts.show(enabled ? 'Saved. The public page shows it within a minute.' : wasOn ? 'The public page is off. It is gone within a minute.' : 'Saved. The public page is off.');
    } catch (error) {
      this.failure.set(failureMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
