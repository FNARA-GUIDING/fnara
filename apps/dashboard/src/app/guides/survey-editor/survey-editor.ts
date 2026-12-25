import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { GuideDraft, SurveyContent, SurveyQuestion } from '@fnara/contracts';
import { TextareaModule } from 'primeng/textarea';
import { EditorFrame } from '../../ui/editor-frame/editor-frame';
import { Panel } from '../../ui/panel/panel';
import { type Draft, GuideEditor } from '../guide-editor';
import { PartList } from '../part-list/part-list';
import { Parts } from '../part-list/parts';
import { type QuestionChange, QuestionFields } from './question-fields/question-fields';
import { MAX_QUESTIONS, QUESTION_KINDS, QUESTION_TYPES, copyQuestion, questionName, questionProblem } from './questions';

/** The questions of a survey, and the message at the end. Everything is in the draft, so the guide page saves it. */
@Component({
  selector: 'app-survey-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EditorFrame, Panel, PartList, QuestionFields, TextareaModule],
  templateUrl: './survey-editor.html',
  host: { class: 'block min-w-0' },
})
export class SurveyEditor {
  protected readonly editor = inject(GuideEditor);

  protected readonly content = computed((): SurveyContent | undefined => (this.editor.draft() as GuideDraft<'survey'>).content);
  /** An old draft can be without questions. */
  private readonly all = computed(() => this.content()?.questions ?? []);
  protected readonly parts = new Parts<SurveyQuestion>(this.all, (change) => this.change((content) => ({ ...content, questions: change(content?.questions ?? []) })));

  protected readonly kinds = QUESTION_KINDS;
  protected readonly types = QUESTION_TYPES;
  protected readonly max = MAX_QUESTIONS;
  protected readonly copy = copyQuestion;
  protected readonly nameOf = questionName;
  protected readonly problemOf = questionProblem;
  protected readonly contentName = computed(() => (this.parts.selected() ? `Question ${this.parts.index() + 1} of ${this.all().length}` : null));

  protected edit(id: string, change: QuestionChange): void {
    this.parts.edit(id, change as Partial<SurveyQuestion>);
  }

  protected thank(thankYou: string): void {
    this.change((content) => ({ ...content, thankYou }));
  }

  private change(change: (content: SurveyContent) => SurveyContent): void {
    // An old draft can lack a part, and is not saved without it.
    const empty: SurveyContent = { questions: [], thankYou: '' };
    this.editor.change((draft) => ({ ...draft, content: change({ ...empty, ...(draft as GuideDraft<'survey'>).content }) }) as Draft);
  }
}
