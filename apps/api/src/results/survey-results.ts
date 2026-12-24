import type { PartResult, QuestionResult, SurveyQuestion } from '@fnara/contracts';
import type { Queryable } from '../database.js';
import { named } from './parts.js';
import type { Period } from './period.js';

/** How many people gave a value. Without a value: how many answered the question. */
interface Tally {
  questionId: string;
  value: unknown;
  isTotal: boolean;
  people: number;
}

/** From the answers and not the events, which do not hold them. */
export async function questionResults(tx: Queryable, { projectId, now }: Period, flowId: string, questions: SurveyQuestion[]): Promise<QuestionResult[]> {
  const tallies = await tx.query<Tally>(
    `with last as (
       select distinct on (a.question_id, r.end_user_id) a.question_id, r.end_user_id, a.answer
       from survey_responses r join survey_answers a on a.project_id = r.project_id and a.response_id = r.id
       where r.project_id = $1 and r.flow_id = $2 and a.answered_at >= lower($3::daterange)::timestamp at time zone 'utc'
         and a.answered_at < upper($3::daterange)::timestamp at time zone 'utc'
       order by a.question_id, r.end_user_id, a.answered_at desc
     )
     select question_id as "questionId", v.value, grouping(v.value) = 1 as "isTotal", count(distinct end_user_id)::int as people
     from last left join lateral jsonb_array_elements(case jsonb_typeof(answer) when 'array' then answer else jsonb_build_array(answer) end) v (value)
       -- Each text would be a value of its own.
       on not question_id = any($4) group by grouping sets ((question_id, v.value), (question_id))`,
    [projectId, flowId, now, questions.filter(({ type }) => type === 'text').map(({ id }) => id)],
  );
  const names = named('Question', questions, ({ title }) => title);
  return questions.map((question, i) => resultOf(question, names[i]!.name, tallies.filter(({ questionId }) => questionId === question.id)));
}

/** Answers that the question does not have, such as a 9 from before the scale went to 5, are left out. */
export function resultOf(question: SurveyQuestion, name: string, tallies: Tally[]): QuestionResult {
  const people = (value: unknown) => tallies.find((tally) => !tally.isTotal && tally.value === value)?.people ?? 0;
  const part: PartResult = { id: question.id, name, people: tallies.find(({ isTotal }) => isTotal)?.people ?? 0 };
  switch (question.type) {
    case 'nps': {
      const counts = Array.from({ length: 11 }, (_, value) => people(value));
      const [detractors, passives, promoters] = [sum(counts.slice(0, 7)), sum(counts.slice(7, 9)), sum(counts.slice(9))];
      const all = sum(counts);
      return { ...part, people: all, type: 'nps', score: all ? Math.round(((promoters - detractors) / all) * 100) : null, promoters, passives, detractors, counts };
    }
    case 'rating': {
      const counts = Array.from({ length: question.points }, (_, i) => people(i + 1));
      const all = sum(counts);
      return { ...part, people: all, type: 'rating', average: all ? Math.round((sum(counts.map((count, i) => count * (i + 1))) / all) * 10) / 10 : null, counts };
    }
    case 'single_choice':
    case 'multiple_choice': {
      const names = named('Answer', question.options, ({ label }) => label);
      return { ...part, type: question.type, options: names.map((option) => ({ ...option, people: people(option.id) })) };
    }
    case 'text':
      return { ...part, type: 'text' };
  }
}

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);
