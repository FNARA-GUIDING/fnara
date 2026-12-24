import type { PersonSurvey } from '@fnara/contracts';

/** An answer in words: `9 of 10`, or the labels of the options. An option that is gone keeps its place. */
export function answerText({ question, answer }: Pick<PersonSurvey['answers'][number], 'question' | 'answer'>): string {
  if (typeof answer === 'number') {
    const highest = question?.type === 'nps' ? 10 : question?.type === 'rating' ? question.points : undefined;
    return highest ? `${answer} of ${highest}` : String(answer);
  }
  if (question?.type === 'single_choice' || question?.type === 'multiple_choice') {
    const chosen = Array.isArray(answer) ? answer : [answer];
    return chosen.map((id) => question.options.find((option) => option.id === id)?.label ?? 'An option that was deleted').join(', ') || 'Nothing chosen';
  }
  // Without the question, the ids say nothing.
  return Array.isArray(answer) ? `${answer.length} chosen` : answer;
}
