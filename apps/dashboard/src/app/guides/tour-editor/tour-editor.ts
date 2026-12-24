import { LiveAnnouncer } from '@angular/cdk/a11y';
import { type CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, linkedSignal, resource, viewChild } from '@angular/core';
import type { Block, GuideDraft, GuideListItem, TourStep } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { BlockEditor } from '../../ui/block-editor/block-editor';
import { EditorFrame } from '../../ui/editor-frame/editor-frame';
import { Icon } from '../../ui/icon/icon';
import { Panel } from '../../ui/panel/panel';
import { type Toast, Toasts } from '../../ui/toasts/toasts';
import { type Draft, GuideEditor } from '../guide-editor';
import { MAX_STEPS, copyStep, insertStep, moveStep, newStep, stepName } from './steps';

/** The steps of a tour and what each one holds. Everything is in the draft, so the guide page saves it. */
@Component({
  selector: 'app-tour-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BlockEditor, ButtonModule, DragDropModule, EditorFrame, Icon, Panel],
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
  /** An old draft can be without steps. */
  protected readonly steps = computed(() => (this.editor.draft() as GuideDraft<'tour'>).content?.steps ?? []);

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
  private readonly frame = viewChild.required(EditorFrame);

  /** The last step that was deleted, and the toast that can bring it back. */
  private deleted?: { id: string; toast: Toast };

  constructor() {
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
  protected choose(id: string): void {
    this.select(id);
    this.afterRender(() => this.frame().showContent());
  }

  /** On a narrow screen the focus goes on to the editor of the new step. Beside the list, it goes to its row. */
  protected add(): void {
    const index = this.steps().length;
    this.insert(index, newStep());
    this.afterRender(() => {
      if (!this.frame().showContent()) this.focusStepNow(index);
    });
  }

  protected duplicate(): void {
    const index = this.index() + 1;
    this.insert(index, copyStep(this.selected()!));
    this.focusStep(index);
  }

  protected retryGuides(): void {
    this.guideList.reload();
  }

  protected remove(): void {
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

  /** With the arrow buttons of the selected step. */
  protected move(by: -1 | 1): void {
    const from = this.index();
    const to = from + by;
    this.reorder(from, to);
    // Moving the element takes the focus away. At the end of the list the other arrow is the one that still works.
    const isAtEnd = by < 0 ? to === 0 : to === this.steps().length - 1;
    this.focus(`[data-move="${by < 0 !== isAtEnd ? 'up' : 'down'}"] button`);
  }

  protected drop({ previousIndex, currentIndex }: CdkDragDrop<unknown>): void {
    if (previousIndex !== currentIndex) this.reorder(previousIndex, currentIndex);
  }

  protected setBlocks(stepId: string, blocks: Block[]): void {
    this.changeStep(stepId, { blocks });
  }

  /** Every other field of the step stays as it is. */
  private changeStep(stepId: string, change: Partial<TourStep>): void {
    this.setSteps((steps) => steps.map((step) => (step.id === stepId ? { ...step, ...change } : step)));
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

  private focus(selector: string): void {
    this.afterRender(() => this.host.querySelector<HTMLElement>(selector)?.focus());
  }

  /** Once the change is on the page. */
  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}
