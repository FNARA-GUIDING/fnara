import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, resource } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import type { Guide } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { StatusBadge } from '../../ui/badge/status-badge';
import { Callout } from '../../ui/callout/callout';
import { Confirm } from '../../ui/confirm/confirm';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { Icon } from '../../ui/icon/icon';
import { IconTile } from '../../ui/icon/icon-tile';
import { LoadState } from '../../ui/load-state/load-state';
import { Menu } from '../../ui/menu/menu';
import { Toasts } from '../../ui/toasts/toasts';
import { ago } from '../ago';
import { GuideActions, LateChanges } from '../guide-actions';
import { GuideDialogs } from '../guide-dialogs/guide-dialogs';
import { GuideEditor } from '../guide-editor';
import { statusOf } from '../guide-status';
import { GUIDE_TYPES } from '../guide-types';
import { ListFilters } from '../list-filters';
import { StudioWait } from '../studio/studio-wait';

const TABS = [
  { path: '', label: 'Content' },
  { path: 'audience', label: 'Audience and timing' },
  { path: 'languages', label: 'Languages' },
  { path: 'results', label: 'Results' },
  { path: 'history', label: 'History' },
];

/** How long leaving waits for a save that is the only copy. */
const LEAVE_WAIT_MS = 3000;

/** The frame around one guide: its name, status and save state, the tabs, and what can be done with it. */
@Component({
  selector: 'app-guide-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, EmptyState, GuideDialogs, Icon, IconTile, LoadState, Menu, RouterLink, RouterLinkActive, RouterOutlet, StatusBadge],
  providers: [GuideEditor, GuideActions, StudioWait],
  templateUrl: './guide-page.html',
  host: {
    class: 'block',
    '(window:online)': 'editor.flush()',
    '(window:beforeunload)': 'warn($event)',
  },
})
export class GuidePage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);
  protected readonly current = inject(CurrentWorkspace);
  protected readonly editor = inject(GuideEditor);
  protected readonly actions = inject(GuideActions);

  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('guideId')!;
  private readonly path = this.current.apiPath(`/guides/${this.id}`);
  protected readonly back = inject(ListFilters).of.get(this.current.id) ?? {};
  protected readonly tabs = TABS;
  protected readonly types = GUIDE_TYPES;

  protected readonly loading = resource({
    loader: async ({ abortSignal }) => {
      this.editor.open(await this.api.get<Guide>(this.path, { signal: abortSignal }));
      return true;
    },
  });
  protected readonly gone = computed(() => {
    const error = this.loading.error();
    return error instanceof ApiFailure && error.code === 'not_found';
  });

  protected readonly guide = this.editor.guide;
  protected readonly status = computed(() => statusOf(this.guide()!));
  protected readonly changed = computed(() => this.guide()!.hasUnpublishedChanges || this.editor.draftChanged());
  protected readonly savedText = computed(() => {
    switch (this.editor.state()) {
      case 'saving':
        return 'Saving';
      case 'unsaved':
        return 'Not saved';
      default:
        return `Saved ${ago(this.guide()!.savedAt)}`;
    }
  });
  /** The website of the workspace, at the first page the guide is limited to. */
  protected readonly site = computed(() => {
    const website = this.current.workspace()?.website;
    if (!website) return null;
    const rule = this.editor.draft().targeting?.pages?.find(({ op }) => op === 'path_is' || op === 'path_starts_with');
    // A draft can hold anything, such as half an address or one that leads to another site.
    if (!rule?.value.startsWith('/') || !URL.canParse(rule.value, website)) return website;
    const page = new URL(rule.value, website);
    return page.origin === new URL(website).origin ? page.href : website;
  });
  protected readonly menu = computed(() => {
    const guide = this.guide();
    return guide ? this.actions.menu(guide) : [];
  });

  constructor() {
    this.actions.host = {
      saveFirst: async () => {
        const saved = await this.editor.flush();
        if (!saved) this.toasts.show('Your changes are not saved yet. Try again in a moment.');
        return saved;
      },
      changed: (guide) => void (guide ? this.editor.apply(guide) : this.refresh()),
      deleted: (id) => {
        if (id === this.id) this.editor.discard();
        void this.router.navigate([this.current.url('guides')], { queryParams: this.back });
      },
      duplicated: (copy) => void this.router.navigateByUrl(this.current.url(`guides/${copy.id}`)),
    };
    inject(LateChanges)
      .guides.pipe(takeUntilDestroyed())
      .subscribe((guide) => {
        if (guide.id === this.id && this.guide()) this.editor.apply(guide);
      });
    inject(DestroyRef).onDestroy(() => {
      if (this.guide()) void this.editor.close();
    });
  }

  /** The route asks this. Only when the browser could not keep a copy: otherwise nothing is lost by leaving. */
  async canLeave(): Promise<boolean> {
    if (!this.editor.keepFailed() || this.editor.state() === 'saved') return true;
    const waited = new Promise<false>((resolve) => setTimeout(resolve, LEAVE_WAIT_MS, false));
    if (await Promise.race([this.editor.flush(), waited])) return true;
    return this.confirm.ask({
      title: 'Leave without saving?',
      text: 'Your changes are not saved, and this browser cannot keep them. If you leave, they are lost.',
      action: 'Leave page',
      danger: true,
    });
  }

  protected publish(): void {
    void this.actions.publish(() => this.guide()!);
  }

  /** Like `canLeave`, for closing and reloading. */
  protected warn(event: Event): void {
    if (this.editor.keepFailed() && this.editor.state() !== 'saved') event.preventDefault();
  }

  private async refresh(): Promise<void> {
    try {
      this.editor.apply(await this.api.get<Guide>(this.path));
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }
}
