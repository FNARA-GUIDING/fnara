import { LiveAnnouncer } from '@angular/cdk/a11y';
import { type CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, linkedSignal, resource, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import type { Block, GuideDraft, GuideListItem, PublishProblem, TourContent, TourStep } from '@fnara/contracts';
import { stepDraftProblems } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { BlockEditor } from '../../ui/block-editor/block-editor';
import { DOUBLE_PRESS_MS } from '../../ui/double-press';
import { EditorFrame } from '../../ui/editor-frame/editor-frame';
import { Icon } from '../../ui/icon/icon';
import { Panel } from '../../ui/panel/panel';
import { PictureDialog } from '../../ui/picture-dialog/picture-dialog';
import { type Toast, Toasts } from '../../ui/toasts/toasts';
import { type Draft, GuideEditor } from '../guide-editor';
import { StepSettings } from './step-settings/step-settings';
import { TourSettings } from './step-settings/tour-settings';
import { TourPreview } from './tour-preview/tour-preview';
import { type StepChange, MAX_STEPS, changeStep, copyStep, insertStep, moveStep, newStep, stepName } from './steps';
import { linkTargets, unfinishedLines } from './unfinished';

/**
 * The widest a tour card shows a picture, for screens with two pixels in each direction: the widest card of the SDK
 * (`WIDTHS` in its `tour-card.ts`, 640) without the padding on both sides (`.body` in its `layer.ts`, 18).
 */
const PICTURE_WIDTH = (640 - 2 * 18) * 2;

/** The steps of a tour and what each one holds. Everything is in the draft, so the guide page saves it. */
@Component({
  selector: 'app-tour-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BlockEditor, ButtonModule, DragDropModule, EditorFrame, Icon, Panel, PictureDialog, StepSettings, TourPreview, TourSettings],
  templateUrl: './tour-editor.html',
  host: { class: 'block min-w-0' },
})
export class TourEditor {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly toasts = inject(Toasts);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  protected readonly editor = inject(GuideEditor);

  protected readonly maxSteps = MAX_STEPS;
  protected readonly stepName = stepName;
  protected readonly content = computed((): TourContent | undefined => (this.editor.draft() as GuideDraft<'tour'>).content);
  /** An old draft can be without steps. */
  protected readonly steps = computed(() => this.content()?.steps ?? []);

  /** When the selected step is gone, the one that is now in its place is selected, or the last one. */
  private readonly selectedId = linkedSignal<TourStep[], string | undefined>({
    source: this.steps,
    computation: (steps, previous) => {
      if (steps.some(({ id }) => id === previous?.value)) return previous!.value;
      const was = previous?.source.findIndex(({ id }) => id === previous.value) ?? 0;
      return steps[Math.min(Math.max(was, 0), steps.length - 1)]?.id;
    },
  });
  protected readonly index = computed(() => this.steps().findIndex(({ id }) => id === this.selectedId()));
  protected readonly selected = computed((): TourStep | undefined => this.steps()[this.index()]);
  /** An old draft can have a step without blocks. */
  protected readonly blocks = computed(() => this.selected()?.blocks ?? []);

  // For the button that starts another guide. Without an answer, the list is empty.
  private readonly guideList = resource({
    loader: ({ abortSignal }) => this.api.get<GuideListItem[]>(this.current.apiPath('/guides'), { signal: abortSignal }),
  });
  protected readonly otherGuides = computed(() =>
    this.guideList.hasValue() ? this.guideList.value().filter(({ id, stage }) => id !== this.editor.guide()!.id && stage !== 'archived') : [],
  );

  protected readonly guidesState = computed(() => (this.guideList.isLoading() ? 'loading' : this.guideList.error() ? 'failed' : 'ready'));
  /** Not known while the list loads or after it failed: then no link marks a step. */
  private readonly targets = computed(() => (this.guideList.hasValue() ? linkTargets(this.guideList.value()) : undefined));
  /** A step that did not change is the same object, so typing in one step checks only that one. */
  private readonly check = computed(() => {
    const targets = this.targets();
    const checked = new WeakMap<TourStep, PublishProblem[]>();
    return (step: TourStep): PublishProblem[] => {
      const problems = checked.get(step) ?? stepDraftProblems(step, targets);
      checked.set(step, problems);
      return problems;
    };
  });
  /** The steps that publishing would refuse. */
  protected readonly unfinished = computed(() => {
    const check = this.check();
    return new Set(this.steps().filter((step) => check(step).length).map(({ id }) => id));
  });
  private readonly blockEditor = viewChild(BlockEditor);
  protected readonly missing = computed(() => {
    const step = this.selected();
    return step ? unfinishedLines(step, this.check()(step), this.blockEditor()?.openId() ?? null) : [];
  });
  private readonly frame = viewChild.required(EditorFrame);
  private readonly pictures = viewChild.required(PictureDialog);
  protected readonly choosePicture = () => this.pictures().ask(PICTURE_WIDTH);

  /** The time stamp of the press that deleted the last step. */
  private deletedAt = -Infinity;

  /** The arrow of the last press, when that was one. */
  private arrow?: -1 | 1;

  /** The last step that was deleted, and the toast that can bring it back. */
  private deleted?: { id: string; toast: Toast };

  constructor() {
    // A link can name the step to begin with, such as the one on the Publish page.
    const asked = inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap.get('step');
    if (asked) this.afterRender(() => this.show(asked));
    // The toast outlives this tab and the draft it was made on. Its Undo must not reach another one.
    effect((onCleanup) => {
      this.editor.draftReplaced();
      onCleanup(() => this.withdrawUndo());
    });
    // Nor may it go over the limit, or bring back a step that is already back.
    effect(() => {
      const steps = this.steps();
      if (steps.length >= MAX_STEPS || steps.some(({ id }) => id === this.deleted?.id)) this.withdrawUndo();
    });
  }

  /** By the person, in the list. Its editor comes into view. */
  protected choose(id: string, event: MouseEvent): void {
    if (this.isStray(event)) return;
    this.select(id);
    this.afterRender(() => this.frame().showContent());
  }

  /** Chooses a step, brings it into view and gives it the focus. An id that no step has does nothing. */
  private show(id: string): void {
    const index = this.steps().findIndex((step) => step.id === id);
    if (index < 0) return;
    this.select(id);
    this.afterRender(() => {
      // On a narrow screen the editor of the step has the focus by now.
      if (this.frame().showContent()) return;
      this.focusStepNow(index);
      this.host.querySelectorAll('li:has(> div > [data-step])')[index]!.scrollIntoView({ block: 'nearest' });
    });
  }

  /** On a narrow screen the focus goes on to the editor of the new step. Beside the list, it goes to its row. */
  protected add(event: MouseEvent): void {
    if (this.isStray(event)) return;
    const index = this.steps().length;
    this.insert(index, newStep());
    this.afterRender(() => {
      if (!this.frame().showContent()) this.focusStepNow(index);
    });
  }

  protected duplicate(event: MouseEvent): void {
    if (this.isStray(event)) return;
    const index = this.index() + 1;
    this.insert(index, copyStep(this.selected()!));
    this.focusStep(index);
  }

  protected retryGuides(): void {
    this.guideList.reload();
  }

  protected remove(event: MouseEvent): void {
    if (this.isStray(event)) return;
    // Losing a second step loses work, so this does not rest on `detail` alone. Key presses have 0 there.
    if (event.detail > 0 && event.timeStamp - this.deletedAt < DOUBLE_PRESS_MS) return;
    this.deletedAt = event.timeStamp;
    const step = this.selected()!;
    const index = this.index();
    this.setSteps((steps) => steps.filter(({ id }) => id !== step.id));
    this.focusStep(Math.min(index, this.steps().length - 1));
    const toast = this.toasts.show(`Step ${index + 1} deleted`, () => {
      this.insert(index, step);
      this.focusStep(index);
    });
    this.deleted = { id: step.id, toast };
  }

  /** With the arrow buttons of the selected step. The pressed one stays where it is, so it can be pressed again. */
  protected move(by: -1 | 1, event: MouseEvent): void {
    // A double click on an arrow moves twice. One that began on something else must not move anything.
    if (this.isStray(event, by)) return;
    const arrow = (of: -1 | 1) => this.host.querySelector<HTMLElement>(`[data-move="${of < 0 ? 'up' : 'down'}"] button`)!;
    const was = arrow(by).getBoundingClientRect();
    const from = this.index();
    const to = from + by;
    this.reorder(from, to);
    // At the end of the list the other arrow is the one that still works.
    const isAtEnd = by < 0 ? to === 0 : to === this.steps().length - 1;
    this.afterRender(() => {
      this.frame().holdInPlace(arrow(by), was, event.timeStamp);
      const next = arrow(isAtEnd ? (-by as -1 | 1) : by);
      // Moving the element can take the focus away.
      next.focus({ preventScroll: true });
      // By keyboard, the step is followed also where the arrow could not be held in place.
      if (event.detail === 0) next.closest('li')!.scrollIntoView({ block: 'nearest' });
    });
  }

  protected drop({ previousIndex, currentIndex }: CdkDragDrop<unknown>): void {
    if (previousIndex !== currentIndex) this.reorder(previousIndex, currentIndex);
  }

  protected setBlocks(stepId: string, blocks: Block[]): void {
    this.editStep(stepId, () => ({ blocks }));
  }

  protected editStep(stepId: string, change: StepChange): void {
    this.setSteps((steps) => changeStep(steps, stepId, change));
  }

  protected editTour(change: Partial<TourContent>): void {
    this.editor.change((draft) => ({ ...draft, content: { ...(draft as GuideDraft<'tour'>).content, ...change } }) as Draft);
  }

  private insert(index: number, step: TourStep): void {
    this.setSteps((steps) => insertStep(steps, index, step));
    this.select(step.id);
  }

  private select(id: string): void {
    this.selectedId.set(id);
  }

  private reorder(from: number, to: number): void {
    this.setSteps((steps) => moveStep(steps, from, to));
    void this.announcer.announce(`Step moved to position ${to + 1} of ${this.steps().length}`);
  }

  private setSteps(change: (steps: TourStep[]) => TourStep[]): void {
    this.editor.change((draft) => {
      const { content } = draft as GuideDraft<'tour'>;
      return { ...draft, content: { ...content, steps: change(content?.steps ?? []) } } as Draft;
    });
  }

  private withdrawUndo(): void {
    if (this.deleted) this.toasts.withdraw(this.deleted.toast);
  }

  private focusStep(index: number): void {
    this.afterRender(() => this.focusStepNow(index));
  }

  private focusStepNow(index: number): void {
    this.host.querySelectorAll<HTMLElement>('[data-step]')[index]?.focus();
  }

  /**
   * A press that was aimed at something else: the second of a double click, which would hit what moved under the
   * pointer (the next step's Delete), or one where a move arrow was before. A key press is never one.
   */
  private isStray(event: MouseEvent, arrow?: -1 | 1): boolean {
    const again = event.detail > 1 && (arrow === undefined || arrow !== this.arrow);
    // Asked for every press, so that a double click uses up the spot too.
    const leftBehind = this.frame().isLeftBehind(event);
    const stray = again || leftBehind;
    if (!stray) this.arrow = arrow;
    return stray;
  }

  /** Once the change is on the page. */
  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}
