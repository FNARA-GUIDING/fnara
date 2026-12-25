import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterEveryRender, computed, inject, linkedSignal, resource, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Guide, GuideChanges, GuideDraft, PublishProblem, PublishResult, TourStep } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../core/api/api';
import { ApiFailure, failureMessage } from '../core/api/api-failure';
import { AuthService } from '../core/auth/auth.service';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { ago } from '../guides/ago';
import { hasUnsaved, SAVE_TIMEOUT_MS } from '../guides/guide-editor';
import { GUIDE_TYPES } from '../guides/guide-types';
import { stepName } from '../guides/tour-editor/steps';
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

const LIMIT = { timeout: SAVE_TIMEOUT_MS };
/** A problem inside a step of a tour, by the number of the step. */
const IN_STEP = /^content\.steps\.(\d+)(?:\.|$)/;
const UNSAVED = 'This guide has changes that were not saved. Open it and check them.';
const SEVERAL_UNSAVED = 'These guides have changes that were not saved. Open them and check them.';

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
  /** The check's result and the button that publishes. */
  private readonly foot = viewChild<ElementRef<HTMLElement>>('foot');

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
  /** Goes up when the browser is found to hold a copy that it did not have before: storage tells nobody. */
  private readonly copies = signal(0);
  /** Changes that only this browser has would be left out: the guide page saves them, or asks what to do. */
  private readonly unsaved = computed(() => {
    this.copies();
    return new Set(this.rows().filter((row) => this.hasCopy(row)).map(({ id }) => id));
  });

  private readonly check = resource({
    params: () => {
      const ids = this.pickedRows().filter(({ id }) => !this.unsaved().has(id)).map(({ id }) => id);
      return this.data.hasValue() && ids.length ? ids : undefined;
    },
    loader: ({ params, abortSignal }) =>
      settle(params, async (itemIds) => {
        abortSignal.throwIfAborted();
        return (await this.api.post<PublishResult>(this.current.apiPath('/publish/check'), { itemIds }, LIMIT)).items;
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
    // The last answer can be from before a copy appeared.
    return this.pickedRows().filter(({ id }) => ready.has(id) && !this.unsaved().has(id));
  });
  protected readonly readyCount = computed(() => this.ready().length);
  protected readonly pickedCount = computed(() => this.pickedRows().length);
  protected readonly others = computed(() => (this.pickedCount() && !this.checking() ? (this.checked()?.others ?? []) : []));

  /** The tours with a problem inside a step, with when each was saved: their drafts are needed to name the step. */
  private readonly toName = computed(() => {
    const found = [
      ...this.rows().flatMap((row) => (this.problemsOf(row).some(({ path }) => IN_STEP.test(path)) ? [row.id] : [])),
      ...this.others().flatMap(({ itemId, problems }) => (problems.some(({ path }) => IN_STEP.test(path)) ? [itemId] : [])),
    ];
    return found.flatMap((id) => (this.tourOf(id) ? [`${id}@${this.tourOf(id)!.savedAt}`] : [])).join(' ');
  });
  /** Without an answer, a step is named by its number alone. */
  private readonly tourSteps = resource({
    params: () => this.toName() || undefined,
    loader: async ({ params, abortSignal }) =>
      new Map(
        await Promise.all(
          params.split(' ').map(async (key): Promise<[string, TourStep[]]> => {
            const id = key.split('@')[0]!;
            try {
              const { draft } = await this.api.get<Guide>(itemPath(this.current, { kind: 'guide', id }), { signal: abortSignal, ...LIMIT });
              return [id, (draft as GuideDraft<'tour'> | undefined)?.content?.steps ?? []];
            } catch {
              return [id, []];
            }
          }),
        ),
      ),
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.left = true));
    void this.releases.refresh();
    // An answer can take the focus away: what had it is gone, has moved or is disabled. Then it goes to the heading.
    let held = document.activeElement !== document.body;
    // Also after a click, which can take the focus away too: that was the person, and stays so.
    const note = () => (held = document.activeElement !== document.body);
    const events = ['focusin', 'mouseup'];
    events.forEach((event) => document.addEventListener(event, note));
    inject(DestroyRef).onDestroy(() => events.forEach((event) => document.removeEventListener(event, note)));
    // In `read`, so after the releases panel has kept its own.
    afterEveryRender({
      read: () => {
        const at = document.activeElement;
        if (held && (at === document.body || at?.matches(':disabled'))) this.top()?.nativeElement.focus({ preventScroll: true });
      },
    });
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
    if (this.unsaved().has(row.id)) return [{ path: '', message: UNSAVED }];
    return this.checked()?.problems.get(row.id)?.problems ?? [];
  }

  /**
   * Which step of a tour a problem is in, when it is in one. The id leads to the step. What is live and would break has
   * the numbers of its live version, so it names none while its draft differs from that.
   */
  protected placeOf(itemId: string, path: string): { number: number; name: string; id?: string } | null {
    const [, index] = IN_STEP.exec(path) ?? [];
    const tour = this.tourOf(itemId);
    if (index === undefined || !tour || (tour.hasUnpublishedChanges && !this.rows().some((row) => row.id === itemId && this.isPicked(row)))) return null;
    const number = Number(index) + 1;
    const step = this.tourSteps.hasValue() ? this.tourSteps.value().get(itemId)?.[Number(index)] : undefined;
    return { number, name: step ? `Step ${number}, ${stepName(step)}` : `Step ${number}`, id: step?.id };
  }

  private tourOf(itemId: string): PublishItem | undefined {
    return this.data.hasValue() ? this.data.value().items.find(({ id, type }) => id === itemId && type === 'tour') : undefined;
  }

  /** Where to fix it. Null for articles, which have no page yet. */
  protected fixLink(itemId: string, path: string): string | null {
    const item = this.data.hasValue() ? this.data.value().items.find(({ id }) => id === itemId) : undefined;
    if (item?.kind === 'update') return this.current.url(`updates/${itemId}`);
    if (item?.kind !== 'guide') return null;
    return this.current.url(`guides/${itemId}${path.startsWith('targeting') ? '/audience' : ''}`);
  }

  protected retry(): void {
    this.list.reload();
    // "Check again" goes with the problem. Its place is at the end of a long list, so the page stays there.
    this.foot()?.nativeElement.focus({ preventScroll: true });
  }

  protected async publish(): Promise<void> {
    let rows = this.ready();
    if (this.busy() || rows.length === 0) return;
    this.notice.set('');
    const kept = rows.filter((row) => this.hasCopy(row));
    if (kept.length > 0) {
      this.copies.update((count) => count + 1);
      rows = rows.filter((row) => !kept.includes(row));
      this.tell(`${kept.map(({ name }) => `“${name}”`).join(', ')}: ${kept.length === 1 ? UNSAVED : SEVERAL_UNSAVED}`);
      // The button is disabled now.
      if (rows.length === 0) return this.focusTop();
    }
    this.busy.set('publish');
    let sent = false;
    try {
      // Somebody may have saved, paused or deleted one of them since the list was loaded.
      const now = new Map((await loadItems(this.api, this.current)).map((item) => [item.id, item]));
      const moved = rows.filter(({ id, savedAt, stage }) => now.get(id)?.savedAt !== savedAt || now.get(id)?.stage !== stage);
      if (moved.length > 0) {
        const names = moved.map(({ name }) => `“${name}”`).join(', ');
        this.tell(`Nothing was published. ${names} changed since this list was loaded. Check the list, then publish again.`);
        this.list.reload();
        return;
      }
      sent = true;
      const { items } = await this.api.post<PublishResult>(this.current.apiPath('/publish'), { itemIds: rows.map(({ id }) => id) }, LIMIT);
      if (items.length > 0) {
        this.tell('Nothing was published. Something changed in the meantime. Check the problems, then publish again.');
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
      if (sent && unanswered(error)) {
        // The server may have done it.
        this.tell('We got no answer, so we do not know whether it was published. Check the list and the releases before you try again.');
        this.list.reload();
        this.count.reload();
        void this.releases.refresh();
      } else this.failed(error);
    } finally {
      this.busy.set(null);
      this.focusTop();
    }
  }

  protected async discard(row: PublishRow): Promise<void> {
    if (this.busy()) return;
    if (this.hasCopy(row)) {
      this.copies.update((count) => count + 1);
      return void this.toasts.show('Open this guide first: it has changes that were not saved.');
    }
    this.busy.set('discard');
    this.notice.set('');
    // Of this row, whatever the list shows by the time the answers are there.
    const { id, name, savedAt } = row;
    const path = itemPath(this.current, row);
    let sent = false;
    try {
      const item = await this.api.get<Pick<Guide, 'revision' | 'savedAt' | 'savedBy'>>(path, LIMIT);
      // Its question would show on the next page.
      if (this.left) return;
      if (item.savedAt !== savedAt) {
        this.notice.set(`Nothing was discarded. ${item.savedBy ?? 'Someone'} saved “${name}” since this list was loaded. Check the changes first.`);
        this.list.reload();
        return this.focusTop();
      }
      const yes = await this.confirm.ask({
        title: `Discard changes to “${name}”?`,
        text: 'The draft goes back to what is live now. The unpublished changes are lost, and this cannot be undone. Translations stay as they are.',
        action: 'Discard changes',
        danger: true,
      });
      if (!yes) return;
      sent = true;
      await this.api.post(`${path}/discard`, { revision: item.revision }, LIMIT);
      this.toasts.show('Changes discarded');
      this.forget([id]);
      this.list.reload();
      this.count.reload();
    } catch (error) {
      if (sent && unanswered(error)) {
        this.tell(`We got no answer, so we do not know whether the changes to “${name}” were discarded. Check the list.`);
        this.list.reload();
        this.count.reload();
      } else this.failed(error);
      this.focusTop();
    } finally {
      this.busy.set(null);
    }
  }

  private hasCopy({ kind, id }: PublishRow): boolean {
    return kind === 'guide' && hasUnsaved(this.account, id);
  }

  /** In the page, or in a toast for a person who has left it. */
  private tell(message: string): void {
    if (this.left) this.toasts.show(message);
    else this.notice.set(message);
  }

  /** For items that are not as the person saw them any more. */
  private forget(ids: string[]): void {
    this.choices.update((choices) => new Map([...choices].filter(([id]) => !ids.includes(id))));
  }

  private failed(error: unknown): void {
    this.tell(failureMessage(error));
    // Saved by somebody else, or deleted: the list is out of date.
    if (error instanceof ApiFailure && (error.code === 'conflict' || error.code === 'not_found')) this.list.reload();
  }

  /** To what there is to read. Not when the person has moved on to something outside the list. */
  private focusTop(): void {
    const top = this.top()?.nativeElement;
    const at = document.activeElement;
    if (!this.left && (at === document.body || top?.closest('section')?.contains(at))) top?.focus();
  }

  private async changesOf(item: PublishItem, signal: AbortSignal): Promise<string[] | null> {
    if (!isChanged(item)) return ['Goes live for the first time'];
    try {
      return (await this.api.get<GuideChanges>(`${itemPath(this.current, item)}/changes`, { signal, ...LIMIT })).changes;
    } catch {
      return null;
    }
  }
}

/** No answer: a timeout, or a lost connection. */
const unanswered = (error: unknown) => error instanceof ApiFailure && error.code === 'unreachable';
