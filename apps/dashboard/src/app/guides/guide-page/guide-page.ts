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
import { canLeaveDraft, losesChanges } from '../leave-draft';
import { ListFilters } from '../list-filters';
import { SaveProblems } from '../save-problems/save-problems';
import { StudioWait } from '../studio/studio-wait';
import { Translations } from '../translations/translations';

const TABS = [
  { path: '', label: 'Content' },
  { path: 'audience', label: 'Audience and timing' },
  { path: 'languages', label: 'Languages' },
  { path: 'results', label: 'Results' },
  { path: 'history', label: 'History' },
];

/** The frame around one guide: its name, status and save state, the tabs, and what can be done with it. */
@Component({
  selector: 'app-guide-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, EmptyState, GuideDialogs, Icon, IconTile, LoadState, Menu, RouterLink, RouterLinkActive, RouterOutlet, SaveProblems, StatusBadge],
  providers: [GuideEditor, GuideActions, StudioWait, Translations],
  templateUrl: './guide-page.html',
  host: {
    class: 'block',
    '(window:online)': 'translations.flush(); editor.flush()',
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
  protected readonly translations = inject(Translations);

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
  protected readonly changed = computed(() => this.guide()!.hasUnpublishedChanges || this.editor.draftChanged() || this.translations.state() !== 'saved');
  protected readonly savedText = computed(() => {
    switch (this.saveState()) {
      case 'saving':
        return 'Saving';
      case 'unsaved':
        return 'Not saved';
      default:
        return `Saved ${ago(this.guide()!.savedAt)}`;
    }
  });
  protected readonly saveState = computed(() => {
    const states = [this.editor.state(), this.translations.state()];
    return states.find((state) => state === 'saving') ?? states.find((state) => state === 'unsaved') ?? 'saved';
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
        const saved = (await this.editor.flush()) && (await this.translations.flush());
        if (!saved) this.toasts.show('Your changes are not saved yet. Try again in a moment.');
        return saved;
      },
      changed: (guide) => {
        if (guide) this.editor.apply(guide);
        else void this.refresh();
        this.translations.reload();
      },
      deleted: (id) => {
        if (id === this.id) {
          this.editor.discard();
          this.translations.forget();
        }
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
      if (!this.guide()) return;
      void this.editor.close();
      void this.translations.close();
    });
  }

  /** The route asks this. Only when the browser has no copy: otherwise nothing is lost by leaving. */
  async canLeave(): Promise<boolean> {
    return (await canLeaveDraft(this.editor, this.confirm)) && canLeaveDraft(this.translations, this.confirm);
  }

  protected publish(): void {
    void this.actions.publish(() => this.guide()!);
  }

  /** Like `canLeave`, for closing and reloading. */
  protected warn(event: Event): void {
    if (losesChanges(this.editor) || losesChanges(this.translations)) event.preventDefault();
  }

  private async refresh(): Promise<void> {
    try {
      this.editor.apply(await this.api.get<Guide>(this.path));
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }
}
