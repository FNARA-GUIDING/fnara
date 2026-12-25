import type { ChoiceQuestion, SurveyQuestion } from '@fnara/contracts';
import { surveyQuestionSchema } from '@fnara/contracts/schemas';
import { newId } from '../../core/new-id';
import type { IconName } from '../../ui/icon/icons';
import type { PartKind } from '../part-list/part-list';

/** The most that `surveyContentSchema` takes. */
export const MAX_QUESTIONS = 20;
/** That `choiceQuestionSchema` takes. */
export const MIN_CHOICES = 2;
export const MAX_CHOICES = 20;

export const QUESTION_TYPES: Record<SurveyQuestion['type'], { label: string; icon: IconName }> = {
  nps: { label: '0 to 10, how likely', icon: 'chart' },
  rating: { label: 'Rating', icon: 'flag' },
  single_choice: { label: 'One choice', icon: 'circleCheck' },
  multiple_choice: { label: 'Several choices', icon: 'checklist' },
  text: { label: 'Open text', icon: 'text' },
};

export const newChoice = (): ChoiceQuestion['options'][number] => ({ id: newId(), label: '' });

export function newQuestion(type: SurveyQuestion['type']): SurveyQuestion {
  const base = { id: newId(), title: '', required: type !== 'text' };
  switch (type) {
    case 'rating':
      return { ...base, type, points: 5 };
    case 'single_choice':
    case 'multiple_choice':
      return { ...base, type, options: [newChoice(), newChoice()] };
    default:
      return { ...base, type };
  }
}

export const QUESTION_KINDS: PartKind<SurveyQuestion>[] = (Object.keys(QUESTION_TYPES) as SurveyQuestion['type'][]).map((type) => ({ ...QUESTION_TYPES[type], make: () => newQuestion(type) }));

export function copyQuestion(question: SurveyQuestion): SurveyQuestion {
  const copy = { ...structuredClone(question), id: newId() };
  return 'options' in copy ? { ...copy, options: (copy.options ?? []).map((option) => ({ ...option, id: newId() })) } : copy;
}

export const questionName = ({ title }: SurveyQuestion): string => title?.trim() || 'No question yet';

/** In a few words, what the check before publishing would refuse. */
export function questionProblem(question: SurveyQuestion): string | undefined {
  const issues = surveyQuestionSchema.safeParse(question).error?.issues;
  if (!issues) return undefined;
  const isAbout = (field: string) => issues.some(({ path }) => path[0] === field);
  if (isAbout('title')) return 'Question is empty';
  if (isAbout('options')) return 'options' in question && question.options.length >= MIN_CHOICES ? 'A choice is empty' : `Needs ${MIN_CHOICES} choices`;
  return 'Not finished';
}
