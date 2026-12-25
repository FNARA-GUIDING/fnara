import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ChoiceQuestion, RatingQuestion, SurveyQuestion } from '@fnara/contracts';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { Choices } from '../choices/choices';

/** The fields of every type. Each question has only those of its own. */
export type QuestionChange = Partial<Pick<SurveyQuestion, 'title' | 'text' | 'required'> & Pick<RatingQuestion, 'points' | 'lowLabel' | 'highLabel'> & Pick<ChoiceQuestion, 'options'>>;

const POINTS: RatingQuestion['points'][] = [3, 4, 5, 7, 10];

/** What one question asks, and how it is answered. */
@Component({
  selector: 'app-question-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Choices, InputTextModule, TextareaModule],
  templateUrl: './question-fields.html',
  host: { class: 'grid gap-4' },
})
export class QuestionFields {
  readonly question = input.required<SurveyQuestion>();
  readonly changed = output<QuestionChange>();
  protected readonly points = POINTS;

  /** What may be left out is not saved while it is empty. */
  protected optional(field: 'text' | 'lowLabel' | 'highLabel', value: string): void {
    this.changed.emit({ [field]: value.trim() ? value : undefined });
  }
}
