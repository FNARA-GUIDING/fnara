import type { SurveyQuestion } from '@fnara/contracts';
import { surveyQuestionSchema } from '@fnara/contracts/schemas';
import { QUESTION_KINDS, copyQuestion, newQuestion, questionProblem } from './questions';

it('makes every type, which only needs its words to be published', () => {
  expect(QUESTION_KINDS).toHaveLength(5);
  for (const { make } of QUESTION_KINDS) {
    const question = make();
    expect(questionProblem(question)).toBe('Question is empty');
    const written = { ...question, title: 'Why?', ...('options' in question && { options: question.options.map(({ id }) => ({ id, label: 'Yes' })) }) } as SurveyQuestion;
    expect(questionProblem(written)).toBeUndefined();
    expect(surveyQuestionSchema.safeParse(written).success).toBe(true);
  }
});

it('says what is missing in the choices', () => {
  const question = { ...newQuestion('single_choice'), title: 'Which one?' } as SurveyQuestion;
  expect(questionProblem(question)).toBe('A choice is empty');
  expect(questionProblem({ ...question, options: [{ id: 'a', label: 'A' }] } as SurveyQuestion)).toBe('Needs 2 choices');
});

it('copies a question with new ids, because answers are counted by them', () => {
  const question = newQuestion('multiple_choice') as SurveyQuestion & { options: { id: string }[] };
  const copy = copyQuestion(question) as typeof question;
  const ids = [question, copy].flatMap(({ id, options }) => [id, ...options.map((option) => option.id)]);
  expect(new Set(ids).size).toBe(6);
});
