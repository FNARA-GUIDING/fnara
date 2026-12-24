import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, linkedSignal, resource, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Guide, GuideChanges, PublishProblem, PublishResult } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../core/api/api';
import { ApiFailure, failureMessage } from '../core/api/api-failure';
import { AuthService } from '../core/auth/auth.service';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { ago } from '../guides/ago';
import { hasUnsaved } from '../guides/guide-editor';
import { GUIDE_TYPES } from '../guides/guide-types';
import { Callout } from '../ui/callout/callout';
import { Confirm } from '../ui/confirm/confirm';
import { EmptyState } from '../ui/empty-state/empty-state';
import { IconTile } from '../ui/icon/icon-tile';
import type { IconName } from '../ui/icon/icons';
import { LoadState } from '../ui/load-state/load-state';
import { PageHeader } from '../ui/page-header/page-header';
import { Panel } from '../ui/panel/panel';
import { Toasts } from '../ui/toasts/toasts';
import { isChanged, itemPath, loadItems } from './publish-items';
import type { PublishItem, PublishRow, Settled } from './publish.types';
import { ReleaseWatch } from './release-watch';
import { reloader } from './reloader';
import { settle } from './settle';
import { WebsiteReleases } from './website-releases';

/** What waits to be published, and what is on the website. */
@Component({
  selector: 'app-publish-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, EmptyState, IconTile, LoadState, PageHeader, Panel, RouterLink, WebsiteReleases],
  providers: [ReleaseWatch],
  templateUrl: './publish-page.html',
})
export class PublishPage {
  private readonly api = inject(Api);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private readonly account = inject(AuthService).account()?.id;
  private readonly releases = inject(ReleaseWatch);
  protected readonly current = inject(CurrentWorkspace);
  private readonly top = viewChild<ElementRef<HTMLElement>>('top');

  protected readonly ago = ago;
  /** A publish or a discard is under way. */
  protected readonly busy = signal<'publish' | 'discard' | null>(null);
  /** Why the last publish or discard did nothing. */
  protected readonly notice = signal('');
  /** The page is gone, so nothing more is asked or done. */
  private left = false;

  protected readonly data = resource({
    loader: async ({ abortSignal }) => {
      const items = await loadItems(this.api, this.current, abortSignal);
      const rows: PublishRow[] = await Promise.all(
        items.filter((item) => isChanged(item) || item.stage === 'draft').map(async (item) => ({ ...item, changes: await this.changesOf(item, abortSignal) })),
      );
      // So that the top bar counts what is listed here.
      this.count.reload();
      return { items, rows };
    },
  });
  private readonly list = reloader(this.data);
  /** The number in the top bar. */
  private readonly count = reloader(this.current.waiting);
  private readonly rows = computed(() => (this.data.hasValue() ? this.data.value().rows : []));
  protected readonly groups = computed(() =>
    [
      { heading: 'Changes to live items', rows: this.rows().filter(isChanged) },
      { heading: 'Not published yet', rows: this.rows().filter(({ stage }) => stage === 'draft') },
    ].filter(({ rows }) => rows.length > 0),
  );

  /** What the person ticked or unticked. Without that, changes to live items are picked and drafts are not. */
  private readonly choices = signal<ReadonlyMap<string, boolean>>(new Map());
  private readonly pickedRows = computed(() => this.rows().filter((row) => this.isPicked(row)));
  /** Changes that only this browser has would be left out: the guide page saves them, or asks what to do. */
  private readonly unsaved = computed(() => new Set(this.rows().filter(({ kind, id }) => kind === 'guide' && hasUnsaved(this.account, id)).map(({ id }) => id)));

  private readonly check = resource({
    params: () => {
      const ids = this.pickedRows().filter(({ id }) => !this.unsaved().has(id)).map(({ id }) => id);
      return this.data.hasValue() && ids.length ? ids : undefined;
    },
    loader: ({ params, abortSignal }) =>
      settle(params, async (itemIds) => {
        abortSignal.throwIfAborted();
        return (await this.api.post<PublishResult>(this.current.apiPath('/publish/check'), { itemIds })).items;
      }),
  });
  /** The last answer stays while the next one is on its way. */
  protected readonly checked = linkedSignal<Settled | undefined, Settled | undefined>({
    source: () => (this.check.hasValue() ? this.check.value() : undefined),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly checking = computed(() => this.check.isLoading() || this.data.isLoading() || this.list.pending());
  protected readonly checkProblem = computed(() => {
    const error = this.check.error();
    return error && failureMessage(error);
  });
  private readonly ready = computed(() => {
    const ready = new Set(this.checking() || this.checkProblem() ? [] : this.checked()?.ready);
    return this.pickedRows().filter(({ id }) => ready.has(id));
  });
  protected readonly readyCount = computed(() => this.ready().length);
  protected readonly pickedCount = computed(() => this.pickedRows().length);
  protected readonly others = computed(() => (this.pickedCount() && !this.checking() ? (this.checked()?.others ?? []) : []));

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.left = true));
    void this.releases.refresh();
  }

  protected isPicked(row: PublishRow): boolean {
    return this.choices().get(row.id) ?? isChanged(row);
  }

  protected pick(rows: PublishRow[], picked: boolean): void {
    this.notice.set('');
    this.choices.update((choices) => new Map([...choices, ...rows.map(({ id }) => [id, picked] as const)]));
  }

  protected allPicked(rows: PublishRow[]): boolean {
    return rows.every((row) => this.isPicked(row));
  }

  protected icon({ kind, type }: PublishRow): IconName {
    return type ? GUIDE_TYPES[type].icon : kind === 'article' ? 'book' : 'megaphone';
  }

  protected kindName({ kind, type }: PublishRow): string {
    return type ? GUIDE_TYPES[type].label : kind === 'article' ? 'Article' : 'Product update';
  }

  /** What stands in the way of publishing this row. Only picked rows are checked. */
  protected problemsOf(row: PublishRow): PublishProblem[] {
    if (!this.isPicked(row)) return [];
    if (this.unsaved().has(row.id)) return [{ path: '', message: 'This guide has changes that were not saved. Open it and check them.' }];
    return this.checked()?.problems.get(row.id)?.problems ?? [];
  }

  /** Where to fix it. Null for articles and updates, which have no page yet. */
  protected fixLink(itemId: string, path: string): string | null {
    const item = this.data.hasValue() ? this.data.value().items.find(({ id }) => id === itemId) : undefined;
    if (item?.kind !== 'guide') return null;
    return this.current.url(`guides/${itemId}${path.startsWith('targeting') ? '/audience' : ''}`);
  }

  protected retry(): void {
    this.list.reload();
  }

  protected async publish(): Promise<void> {
    const rows = this.ready();
    if (this.busy() || rows.length === 0) return;
    this.busy.set('publish');
    this.notice.set('');
    try {
      // Somebody may have saved, paused or deleted one of them since the list was loaded.
      const now = new Map((await loadItems(this.api, this.current)).map((item) => [item.id, item]));
      const moved = rows.filter(({ id, savedAt, stage }) => now.get(id)?.savedAt !== savedAt || now.get(id)?.stage !== stage);
      if (moved.length > 0) {
        const names = moved.map(({ name }) => `“${name}”`).join(', ');
        this.notice.set(`Nothing was published. ${names} changed since this list was loaded. Check the list, then publish again.`);
        this.list.reload();
        return;
      }
      const { items } = await this.api.post<PublishResult>(this.current.apiPath('/publish'), { itemIds: rows.map(({ id }) => id) });
      if (items.length > 0) {
        this.notice.set('Nothing was published. Something changed in the meantime. Check the problems, then publish again.');
        this.list.reload();
        return;
      }
      this.toasts.show(`${rows.length === 1 ? '1 item' : `${rows.length} items`} published. It reaches your site within a minute.`);
      // What was unticked, or left out because of a problem, stays as the person had it.
      this.forget(rows.map(({ id }) => id));
      this.list.reload();
      this.count.reload();
      void this.releases.refresh();
    } catch (error) {
      this.failed(error);
    } finally {
      this.busy.set(null);
      this.focusTop();
    }
  }

  protected async discard(row: PublishRow): Promise<void> {
    if (this.busy()) return;
    if (this.unsaved().has(row.id)) return void this.toasts.show('Open this guide first: it has changes that were not saved.');
    this.busy.set('discard');
    this.notice.set('');
    // Of this row, whatever the list shows by the time the answers are there.
    const { id, name, savedAt } = row;
    const path = itemPath(this.current, row);
    try {
      const item = await this.api.get<Pick<Guide, 'revision' | 'savedAt' | 'savedBy'>>(path);
      // Its question would show on the next page.
      if (this.left) return;
      if (item.savedAt !== savedAt) {
        this.notice.set(`Nothing was discarded. ${item.savedBy ?? 'Someone'} saved “${name}” since this list was loaded. Check the changes first.`);
        this.list.reload();
        return this.focusTop();
      }
      const yes = await this.confirm.ask({
        title: `Discard changes to “${name}”?`,
        text: 'Your draft goes back to what is live now. The unpublished changes are lost, and this cannot be undone. Translations stay as they are.',
        action: 'Discard changes',
        danger: true,
      });
      if (!yes) return;
      await this.api.post(`${path}/discard`, { revision: item.revision });
      this.toasts.show('Changes discarded');
      this.forget([id]);
      this.list.reload();
      this.count.reload();
      this.focusTop();
    } catch (error) {
      this.failed(error);
      this.focusTop();
    } finally {
      this.busy.set(null);
    }
  }

  /** For items that are not as the person saw them any more. */
  private forget(ids: string[]): void {
    this.choices.update((choices) => new Map([...choices].filter(([id]) => !ids.includes(id))));
  }

  private failed(error: unknown): void {
    this.notice.set(failureMessage(error));
    // Saved by somebody else, or deleted: the list is out of date.
    if (error instanceof ApiFailure && (error.code === 'conflict' || error.code === 'not_found')) this.list.reload();
  }

  /** The button that was pressed may be gone. */
  private focusTop(): void {
    if (!this.left) this.top()?.nativeElement.focus();
  }

  private async changesOf(item: PublishItem, signal: AbortSignal): Promise<string[] | null> {
    if (!isChanged(item)) return ['Goes live for the first time'];
    try {
      return (await this.api.get<GuideChanges>(`${itemPath(this.current, item)}/changes`, { signal })).changes;
    } catch {
      return null;
    }
  }
}
