import { ChangeDetectionStrategy, Component, computed, effect, inject, linkedSignal, resource, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { FlowType, Folder, GuideListItem } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { AuthService } from '../../core/auth/auth.service';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { StatusBadge } from '../../ui/badge/status-badge';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { Icon } from '../../ui/icon/icon';
import { IconTile } from '../../ui/icon/icon-tile';
import { LoadState } from '../../ui/load-state/load-state';
import { Menu } from '../../ui/menu/menu';
import { PageHeader } from '../../ui/page-header/page-header';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';
import { ago } from '../ago';
import { Folders } from '../folders/folders';
import { GuideActions, LateChanges } from '../guide-actions';
import { GuideDialogs } from '../guide-dialogs/guide-dialogs';
import { percentage } from '../../results/numbers';
import { hasUnsaved } from '../guide-editor';
import { statusOf } from '../guide-status';
import { GUIDE_TYPES } from '../guide-types';
import { ListFilters } from '../list-filters';
import { NewGuide } from '../new-guide/new-guide';

type Tab = 'all' | 'live' | 'changed' | 'draft' | 'scheduled' | 'archived';

const TABS: { tab: Tab; label: string; empty: string; holds: (guide: GuideListItem) => boolean }[] = [
  { tab: 'all', label: 'All', empty: 'No guides yet', holds: (guide) => guide.stage !== 'archived' },
  { tab: 'live', label: 'Live', empty: 'Nothing live', holds: (guide) => statusOf(guide) === 'published' },
  { tab: 'changed', label: 'Changed', empty: 'No unpublished changes', holds: (guide) => guide.stage === 'published' && guide.hasUnpublishedChanges },
  { tab: 'draft', label: 'Drafts', empty: 'No drafts', holds: (guide) => guide.stage === 'draft' },
  { tab: 'scheduled', label: 'Scheduled', empty: 'Nothing scheduled', holds: (guide) => statusOf(guide) === 'scheduled' },
  { tab: 'archived', label: 'Archived', empty: 'Nothing archived', holds: (guide) => guide.stage === 'archived' },
];

/** All guides. The filters are in the address, so a reload and the back button keep them. */
@Component({
  selector: 'app-guide-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, EmptyState, Folders, GuideDialogs, Icon, IconTile, InputTextModule, LoadState, Menu, NewGuide, PageHeader, Panel, RouterLink, StatusBadge],
  providers: [GuideActions],
  templateUrl: './guide-list.html',
})
export class GuideList {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly current = inject(CurrentWorkspace);
  protected readonly actions = inject(GuideActions);
  private readonly menuPanel = viewChild.required(Menu);

  protected readonly types = GUIDE_TYPES;
  protected readonly typeList = Object.entries(GUIDE_TYPES) as [FlowType, (typeof GUIDE_TYPES)[FlowType]][];
  protected readonly ago = ago;
  protected readonly statusOf = statusOf;
  protected readonly creating = signal(false);
  protected readonly editingFolders = signal(false);

  private readonly params = toSignal(this.route.queryParams, { initialValue: this.route.snapshot.queryParams });
  private readonly value = (name: string) => (this.params()[name] as string | undefined) ?? '';
  protected readonly tab = computed(() => TABS.find(({ tab }) => tab === this.value('show')) ?? TABS[0]!);
  protected readonly text = linkedSignal(() => this.value('search'));
  protected readonly type = computed(() => this.value('type'));
  protected readonly folder = computed(() => this.value('folder'));
  protected readonly bySeen = computed(() => this.value('sort') === 'seen');
  protected readonly filtered = computed(() => !!(this.text() || this.type() || this.folder()));

  protected readonly guides = resource({
    loader: ({ abortSignal }) => this.api.get<GuideListItem[]>(this.current.apiPath('/guides'), { signal: abortSignal }),
  });
  protected readonly folders = resource({
    loader: ({ abortSignal }) => this.api.get<Folder[]>(this.current.apiPath('/folders'), { signal: abortSignal }),
  });
  private readonly folderNames = computed(() => new Map((this.folders.hasValue() ? this.folders.value() : []).map(({ id, name }) => [id, name])));
  protected readonly folderList = computed(() => (this.folders.hasValue() ? this.folders.value() : []));

  /** What the other filters leave, before the tab. */
  private readonly matching = computed(() => {
    const text = this.text().trim().toLowerCase();
    const [type, folder] = [this.type(), this.folder()];
    return (this.guides.hasValue() ? this.guides.value() : []).filter(
      (guide) =>
        (!text || guide.name.toLowerCase().includes(text)) &&
        (!type || guide.type === type) &&
        (!folder || (folder === 'none' ? !guide.folderId : guide.folderId === folder)),
    );
  });
  protected readonly tabs = computed(() => TABS.map(({ tab, label, holds }) => ({ tab, label, count: this.matching().filter(holds).length })));
  protected readonly rows = computed(() => {
    const rows = this.matching().filter(this.tab().holds);
    return this.bySeen() ? rows.sort((a, b) => b.seen - a.seen) : rows;
  });

  protected readonly menuFor = signal<GuideListItem | null>(null);
  protected readonly menu = computed(() => {
    const guide = this.menuFor();
    return guide ? this.actions.menu(guide, { inList: true }) : [];
  });

  constructor() {
    const toasts = inject(Toasts);
    const account = inject(AuthService).account()?.id;
    const filters = inject(ListFilters);
    effect(() => filters.of.set(this.current.id, this.params()));
    const reload = () => this.guides.reload();
    // Changes that only this browser has would be left out: the guide page saves them, or asks what to do.
    const saveFirst = async ({ id }: { id: string }) => {
      if (!hasUnsaved(account, id)) return true;
      await this.router.navigateByUrl(this.current.url(`guides/${id}`));
      toasts.show('This guide had changes that were not saved. Check it, then try again.');
      return false;
    };
    this.actions.host = { saveFirst, changed: reload, deleted: reload, duplicated: reload };
    inject(LateChanges).guides.pipe(takeUntilDestroyed()).subscribe(reload);
    // A folder in the address that was deleted would leave the list empty, under “All folders”.
    effect(() => {
      const folder = this.folder();
      if (!folder || folder === 'none' || this.folders.status() !== 'resolved') return;
      if (!this.folderList().some(({ id }) => id === folder)) untracked(() => this.filter({ folder: null }, { replace: true }));
    });
  }

  protected folderName(guide: GuideListItem): string | undefined {
    return guide.folderId ? this.folderNames().get(guide.folderId) : undefined;
  }

  protected completion(guide: GuideListItem): number {
    // More can complete a guide than saw it: a tour whose steps are all skipped completes without counting as seen.
    return Math.round(percentage(guide.completed, guide.seen) ?? 0);
  }

  /** Typing replaces the address, so Back does not go through every letter. */
  protected filter(change: Record<string, string | null>, { replace = false } = {}): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: change, queryParamsHandling: 'merge', replaceUrl: replace });
  }

  protected search(text: string): void {
    this.text.set(text);
    this.filter({ search: text || null }, { replace: true });
  }

  protected clear(): void {
    this.text.set('');
    this.filter({ search: null, type: null, folder: null });
  }

  protected openMenu(guide: GuideListItem, event: Event): void {
    this.menuFor.set(guide);
    this.menuPanel().toggle(event);
  }

  /** The lists are asked again once the changes of the dialog are through. It can be opened again before that. */
  protected async foldersClosed(pending?: Promise<unknown>): Promise<void> {
    this.editingFolders.set(false);
    await pending;
    this.folders.reload();
    this.guides.reload();
  }
}
