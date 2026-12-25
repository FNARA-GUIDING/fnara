import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { UpdateLabel, UpdateReaction, UpdateSummary } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { AuthService } from '../../core/auth/auth.service';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { dateAndZone } from '../../guides/audience/local-time';
import { hasUnsaved } from '../../guides/guide-editor';
import { statusOf } from '../../guides/guide-status';
import { PublishGuide } from '../../guides/publish-guide/publish-guide';
import { StatusBadge } from '../../ui/badge/status-badge';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { Menu, type MenuEntry } from '../../ui/menu/menu';
import { PageHeader } from '../../ui/page-header/page-header';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';
import { LabelChip } from '../label-chip/label-chip';
import { NewUpdate } from '../new-update/new-update';
import { PageSettings } from '../page-settings/page-settings';
import { UpdateActions } from '../update-actions';
import { UpdateLabels } from '../update-labels/update-labels';
import { asToPublish, titleOf } from '../update-status';

type Tab = 'all' | 'live' | 'scheduled' | 'draft' | 'archived';

const status = (update: UpdateSummary) => statusOf({ stage: update.stage, startsAt: update.publishAt });

const TABS: { tab: Tab; label: string; empty: string; holds: (update: UpdateSummary) => boolean }[] = [
  { tab: 'all', label: 'All', empty: 'No updates yet', holds: ({ stage }) => stage !== 'archived' },
  { tab: 'live', label: 'Live', empty: 'Nothing live', holds: (update) => status(update) === 'published' },
  { tab: 'scheduled', label: 'Scheduled', empty: 'Nothing scheduled', holds: (update) => status(update) === 'scheduled' },
  { tab: 'draft', label: 'Drafts', empty: 'No drafts', holds: ({ stage }) => stage === 'draft' },
  { tab: 'archived', label: 'Archived', empty: 'Nothing archived', holds: ({ stage }) => stage === 'archived' },
];

const REACTIONS: { reaction: UpdateReaction; face: string; name: string }[] = [
  { reaction: 'love', face: '😍', name: 'love it' },
  { reaction: 'neutral', face: '😐', name: 'find it okay' },
  { reaction: 'sad', face: '🙁', name: 'do not like it' },
];

/** All product updates. The filters are in the address, so a reload and the back button keep them. */
@Component({
  selector: 'app-update-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, EmptyState, Icon, InputTextModule, LabelChip, LoadState, Menu, NewUpdate, PageHeader, PageSettings, Panel, PublishGuide, RouterLink, StatusBadge, UpdateLabels],
  providers: [UpdateActions],
  templateUrl: './update-list.html',
})
export class UpdateList {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toasts = inject(Toasts);
  private readonly account = inject(AuthService).account()?.id;
  protected readonly current = inject(CurrentWorkspace);
  protected readonly actions = inject(UpdateActions);
  private readonly menuPanel = viewChild.required(Menu);

  protected readonly status = status;
  protected readonly titleOf = titleOf;
  protected readonly asToPublish = asToPublish;
  protected readonly reactions = REACTIONS;
  protected readonly creating = signal(false);
  protected readonly editingLabels = signal(false);
  protected readonly editingPage = signal(false);

  private readonly params = toSignal(this.route.queryParams, { initialValue: this.route.snapshot.queryParams });
  private readonly value = (name: string) => (this.params()[name] as string | undefined) ?? '';
  protected readonly tab = computed(() => TABS.find(({ tab }) => tab === this.value('show')) ?? TABS[0]!);
  protected readonly text = linkedSignal(() => this.value('search'));
  /** A label in the address that is gone filters nothing. */
  protected readonly label = computed(() => (this.labelsById().has(this.value('label')) ? this.value('label') : ''));
  protected readonly filtered = computed(() => !!(this.text() || this.label()));

  protected readonly updates = resource({
    loader: ({ abortSignal }) => this.api.get<UpdateSummary[]>(this.current.apiPath('/updates'), { signal: abortSignal }),
  });
  private readonly loadedLabels = resource({
    loader: ({ abortSignal }) => this.api.get<UpdateLabel[]>(this.current.apiPath('/update-labels'), { signal: abortSignal }),
  });
  protected readonly labels = computed(() => (this.loadedLabels.hasValue() ? this.loadedLabels.value() : []));
  private readonly labelsById = computed(() => new Map(this.labels().map((label) => [label.id, label])));

  /** What the other filters leave, before the tab. */
  private readonly matching = computed(() => {
    const text = this.text().trim().toLowerCase();
    const label = this.label();
    return (this.updates.hasValue() ? this.updates.value() : []).filter(
      ({ title, summary, labelIds }) => (!text || `${title}\n${summary}`.toLowerCase().includes(text)) && (!label || labelIds.includes(label)),
    );
  });
  protected readonly tabs = computed(() => TABS.map(({ tab, label, holds }) => ({ tab, label, count: this.matching().filter(holds).length })));
  protected readonly rows = computed(() => this.matching().filter(this.tab().holds));

  protected readonly menuFor = signal<UpdateSummary | null>(null);
  protected readonly menu = computed<MenuEntry[][]>(() => {
    const update = this.menuFor();
    if (!update) return [];
    const publishable = update.stage === 'draft' || (update.stage !== 'archived' && update.hasUnpublishedChanges);
    return [
      [
        { label: 'Edit', icon: 'edit', run: () => void this.router.navigateByUrl(this.current.url(`updates/${update.id}`)) },
        ...(publishable ? [{ label: update.stage === 'draft' ? 'Publish' : 'Publish changes', icon: 'flag' as const, run: () => void this.actions.publish(() => update) }] : []),
      ],
      ...this.actions.menu(update),
    ];
  });

  constructor() {
    const reload = () => void this.updates.reload();
    this.actions.host = {
      // Changes that only this browser has would be left out: the page of the update saves them, or asks what to do.
      saveFirst: async ({ id }) => {
        if (!hasUnsaved(this.account, id)) return true;
        await this.router.navigateByUrl(this.current.url(`updates/${id}`));
        this.toasts.show('This update had changes that were not saved. Check it, then try again.');
        return false;
      },
      changed: reload,
      deleted: reload,
    };
  }

  protected labelsOf({ labelIds }: UpdateSummary): UpdateLabel[] {
    return this.labels().filter(({ id }) => labelIds.includes(id));
  }

  protected date(update: UpdateSummary): string {
    if (!update.publishAt) return 'No date yet';
    // A date to come says the time and the zone too, because somebody waits for it.
    return Date.parse(update.publishAt) > Date.now() ? dateAndZone(update.publishAt) : new Date(update.publishAt).toLocaleDateString('en', { dateStyle: 'medium' });
  }

  protected hasReactions({ reactions }: UpdateSummary): boolean {
    return Object.values(reactions).some(Boolean);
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
    this.filter({ search: null, label: null });
  }

  protected openMenu(update: UpdateSummary, event: Event): void {
    this.menuFor.set(update);
    this.menuPanel().toggle(event);
  }

  protected labelsClosed(): void {
    this.editingLabels.set(false);
    this.loadedLabels.reload();
    this.updates.reload();
  }
}
