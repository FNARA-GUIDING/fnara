import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, resource, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink, RouterOutlet, isActive } from '@angular/router';
import type { Block, GuideListItem, Picture, Update, UpdateDraft, UpdateLabel } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { PictureUploads } from '../../core/pictures/picture-uploads';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { ago } from '../../guides/ago';
import { fromLocal, toLocal, zoneText } from '../../guides/audience/local-time';
import { statusOf } from '../../guides/guide-status';
import { DraftEditor } from '../../guides/guide-editor';
import { canLeaveDraft, losesChanges } from '../../guides/leave-draft';
import { PublishGuide } from '../../guides/publish-guide/publish-guide';
import { SaveProblems } from '../../guides/save-problems/save-problems';
import { Translations } from '../../guides/translations/translations';
import { StatusBadge } from '../../ui/badge/status-badge';
import { BlockEditor } from '../../ui/block-editor/block-editor';
import { Confirm } from '../../ui/confirm/confirm';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { Menu } from '../../ui/menu/menu';
import { PageTabs } from '../../ui/page-tabs/page-tabs';
import { Panel } from '../../ui/panel/panel';
import { PictureDialog } from '../../ui/picture-dialog/picture-dialog';
import { Toasts } from '../../ui/toasts/toasts';
import { LabelChip } from '../label-chip/label-chip';
import { UpdateActions } from '../update-actions';
import { UpdateEditor } from '../update-editor';
import { UpdateLabels } from '../update-labels/update-labels';
import { asToPublish, titleOf } from '../update-status';

/**
 * How wide the public page may show a picture, for screens with two pixels in each direction. The panel of the SDK
 * shows it smaller.
 */
const PICTURE_WIDTH = 720 * 2;
/** The most that `finishedUpdateSchema` takes. */
const MAX_LABELS = 10;

const TABS = [
  { path: '', label: 'Content' },
  { path: 'languages', label: 'Languages' },
];

/** One product update: what it says, and when people see it. */
@Component({
  selector: 'app-update-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BlockEditor, ButtonModule, EmptyState, Icon, InputTextModule, LabelChip, LoadState, Menu, PageTabs, Panel, PictureDialog, PublishGuide, RouterLink, RouterOutlet, SaveProblems, StatusBadge, TextareaModule, UpdateLabels],
  providers: [UpdateEditor, { provide: DraftEditor, useExisting: UpdateEditor }, UpdateActions, Translations],
  templateUrl: './update-page.html',
  host: {
    class: 'block',
    '(window:online)': 'translations.flush(); editor.flush()',
    '(window:beforeunload)': 'warn($event)',
  },
})
export class UpdatePage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);
  private readonly uploads = inject(PictureUploads);
  protected readonly current = inject(CurrentWorkspace);
  protected readonly editor = inject(UpdateEditor);
  protected readonly translations = inject(Translations);
  protected readonly actions = inject(UpdateActions);

  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get('updateId')!;
  private readonly path = this.current.apiPath(`/updates/${this.id}`);
  protected readonly tabs = TABS;
  protected readonly url = this.current.url(`updates/${this.id}`);
  /** The content is part of this page. The other tab is a route. */
  protected readonly onContent = isActive(this.url, this.router, { paths: 'exact', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored' });
  protected readonly maxLabels = MAX_LABELS;
  protected readonly asToPublish = asToPublish;

  protected readonly loading = resource({
    loader: async ({ abortSignal }) => {
      this.editor.open(await this.api.get<Update>(this.path, { signal: abortSignal }));
      return true;
    },
  });
  protected readonly gone = computed(() => {
    const error = this.loading.error();
    return error instanceof ApiFailure && error.code === 'not_found';
  });

  protected readonly update = this.editor.update;
  protected readonly draft = this.editor.draft;
  protected readonly title = computed(() => titleOf(this.draft().title));
  protected readonly status = computed(() => statusOf({ stage: this.update()!.stage, startsAt: this.update()!.publishAt }));
  protected readonly changed = computed(() => this.update()!.hasUnpublishedChanges || this.editor.draftChanged() || this.translations.state() !== 'saved');
  protected readonly saveState = computed(() => {
    const states = [this.editor.state(), this.translations.state()];
    return states.includes('unsaved') ? 'unsaved' : states.includes('saving') ? 'saving' : 'saved';
  });
  protected readonly savedText = computed(() => {
    const state = this.saveState();
    return state === 'saving' ? 'Saving' : state === 'unsaved' ? 'Not saved' : `Saved ${ago(this.update()!.savedAt)}`;
  });
  protected readonly menu = computed(() => {
    const update = this.update();
    return update ? this.actions.menu(update) : [];
  });

  /** A button of the update can start a guide. */
  private readonly loadedGuides = resource({
    loader: ({ abortSignal }) => this.api.get<GuideListItem[]>(this.current.apiPath('/guides'), { signal: abortSignal }),
  });
  protected readonly guides = computed(() => (this.loadedGuides.hasValue() ? this.loadedGuides.value().filter(({ stage }) => stage !== 'archived') : []));
  protected readonly guidesState = computed(() => (this.loadedGuides.hasValue() ? 'ready' : this.loadedGuides.error() ? 'failed' : 'loading'));

  protected readonly labels = resource({
    loader: ({ abortSignal }) => this.api.get<UpdateLabel[]>(this.current.apiPath('/update-labels'), { signal: abortSignal }),
  });
  protected readonly editingLabels = signal(false);

  private readonly pictures = viewChild(PictureDialog);
  protected readonly choosePicture = () => this.pictures()!.ask(PICTURE_WIDTH);
  private readonly coverId = computed(() => (this.update() ? this.draft().cover?.assetId : undefined));
  /** The draft only has the id of the cover. Asking for the check of a picture that passed gives its address. */
  protected readonly cover = resource({
    params: () => this.coverId(),
    loader: ({ params: id }): Promise<Picture> => this.uploads.check(this.current.apiPath('/assets'), id),
  });

  protected readonly date = computed(() => {
    const iso = this.draft().publishAt ?? undefined;
    return { local: toLocal(iso), zone: zoneText(iso), isLater: !!iso && Date.parse(iso) > Date.now() };
  });

  constructor() {
    this.actions.host = {
      saveFirst: async () => {
        const saved = (await this.editor.flush()) && (await this.translations.flush());
        if (!saved) this.toasts.show('Your changes are not saved yet. Try again in a moment.');
        return saved;
      },
      changed: (update) => {
        this.editor.apply(update);
        this.translations.reload();
      },
      deleted: () => {
        this.editor.discard();
        this.translations.forget();
        void this.router.navigateByUrl(this.current.url('updates'));
      },
    };
    // The API refuses a draft with a label that was deleted since.
    effect(() => {
      if (!this.update() || this.labels.status() !== 'resolved') return;
      const known = new Set(this.labels.value()!.map(({ id }) => id));
      const { labelIds } = this.draft();
      if (labelIds.some((id) => !known.has(id))) untracked(() => this.change({ labelIds: labelIds.filter((id) => known.has(id)) }));
    });
    inject(DestroyRef).onDestroy(() => {
      if (!this.update()) return;
      void this.editor.close();
      void this.translations.close();
    });
  }

  /** The route asks this. */
  async canLeave(): Promise<boolean> {
    return (await canLeaveDraft(this.editor, this.confirm)) && canLeaveDraft(this.translations, this.confirm);
  }

  /** Like `canLeave`, for closing and reloading. */
  protected warn(event: Event): void {
    if (losesChanges(this.editor) || losesChanges(this.translations)) event.preventDefault();
  }

  protected change(change: Partial<UpdateDraft>): void {
    this.editor.change((draft) => ({ ...draft, ...change }));
  }

  protected setBlocks(blocks: Block[]): void {
    this.change({ blocks });
  }

  protected setLabel(id: string, chosen: boolean): void {
    const others = this.draft().labelIds.filter((other) => other !== id);
    this.change({ labelIds: chosen ? [...others, id] : others });
  }

  protected setDate(field: HTMLInputElement): void {
    // Half a date reads as an empty field.
    if (field.validity.badInput) return;
    this.change({ publishAt: fromLocal(field.value) ?? null });
  }

  protected async chooseCover(): Promise<void> {
    const picture = await this.choosePicture();
    if (picture) this.change({ cover: { assetId: picture.assetId, alt: picture.alt } });
  }

  protected describeCover(alt: string): void {
    this.change({ cover: { ...this.draft().cover!, alt } });
  }

  protected removeCover(): void {
    const { cover } = this.draft();
    this.change({ cover: null });
    this.toasts.show('Cover removed', () => this.change({ cover }));
  }

  protected retryGuides(): void {
    this.loadedGuides.reload();
  }

  protected publish(): void {
    void this.actions.publish(() => this.update()!);
  }

  protected async refresh(): Promise<void> {
    try {
      this.editor.apply(await this.api.get<Update>(this.path));
    } catch (error) {
      this.toasts.show(failureMessage(error));
    }
  }
}
