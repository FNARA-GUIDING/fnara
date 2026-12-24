import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, resource, signal, viewChild } from '@angular/core';
import type { AllowedWebsite, Websites } from '@fnara/contracts';
import { websiteSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Workspaces, websiteName } from '../../core/workspaces/workspaces';
import { Callout } from '../../ui/callout/callout';
import { Confirm } from '../../ui/confirm/confirm';
import { ListRow } from '../../ui/list-row/list-row';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';
import { whatStops } from './website-removal';

/** Which websites may use the public key, and which were turned away. */
@Component({
  selector: 'app-website-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, DatePipe, InputTextModule, ListRow, LoadState, Panel],
  templateUrl: './websites.html',
  host: { class: 'contents' },
})
export class WebsiteSettings {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly mine = inject(Workspaces).mine;
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('website');

  protected readonly websites = resource({
    loader: ({ abortSignal }) => this.api.get<Websites>(this.current.apiPath('/websites'), { signal: abortSignal }),
  });
  protected readonly allowed = computed(() => (this.websites.hasValue() ? this.websites.value()!.allowed : []));
  protected readonly turnedAway = computed(() => (this.websites.hasValue() ? this.websites.value()!.turnedAway : []));
  protected readonly websiteName = websiteName;
  /** One change at a time. */
  protected readonly busy = signal(false);
  protected readonly wrong = signal<string | null>(null);
  protected readonly problem = signal<string | null>(null);

  protected async addTyped(): Promise<void> {
    const field = this.field().nativeElement;
    const parsed = websiteSchema.safeParse({ origin: field.value });
    this.wrong.set(parsed.success ? null : (parsed.error.issues[0]?.message ?? null));
    if (!parsed.success) return field.focus();
    if (await this.allow(parsed.data.origin)) field.value = '';
  }

  protected allow(origin: string): Promise<boolean> {
    return this.change(() => this.api.post<AllowedWebsite>(this.current.apiPath('/websites'), { origin }), `${websiteName(origin)} is allowed`);
  }

  protected ignore(origin: string): Promise<boolean> {
    return this.change(() => this.api.post(this.current.apiPath('/websites/ignore'), { origin }), `${websiteName(origin)} stays blocked, without a notice`);
  }

  protected async remove(origin: string): Promise<void> {
    const agreed = await this.confirm.ask({
      title: `Remove ${websiteName(origin)}?`,
      text: whatStops(origin, this.allowed().map((website) => website.origin)),
      action: 'Remove website',
      danger: true,
    });
    if (!agreed) return;
    await this.change(() => this.api.delete(this.current.apiPath(`/websites?${new URLSearchParams({ origin })}`)), `${websiteName(origin)} is removed`);
  }

  private async change(work: () => Promise<unknown>, done: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.problem.set(null);
    try {
      await work();
      this.toasts.show(done);
      // The first one is the address in the sidebar.
      this.mine.reload();
      return true;
    } catch (error) {
      if (error instanceof ApiFailure && error.fields[0]) this.wrong.set(error.fields[0].message);
      else this.problem.set(failureMessage(error));
      return false;
    } finally {
      // Also after a refusal: a teammate may have been first.
      this.websites.reload();
      this.busy.set(false);
    }
  }
}
