import type { QuestionResult } from '@fnara/contracts';
import type { Bar } from '../bars/bars';
import { people } from '../numbers';

export interface QuestionFigures {
  /** How many answered, and how to read the number. */
  text: string;
  /** The score or the average. */
  figure?: { value: string; label: string };
  charts: { kind: string; bars: Bar[]; compact?: boolean }[];
}

/** What to show for one question of a survey. */
export function questionFigures(question: QuestionResult): QuestionFigures {
  const answered = `${people(question.people)} answered.`;
  switch (question.type) {
    case 'nps': {
      const { score, promoters, passives, detractors, counts } = question;
      return {
        text: `${answered} The score is the percentage of 9 and 10, minus that of 0 to 6.`,
        figure: score === null ? undefined : { value: String(score), label: 'Net Promoter Score, from -100 to 100' },
        charts: [
          {
            kind: 'Group',
            bars: [
              { id: 'promoters', name: 'Promoters (9 and 10)', people: promoters },
              { id: 'passives', name: 'Passives (7 and 8)', people: passives },
              { id: 'detractors', name: 'Detractors (0 to 6)', people: detractors },
            ],
          },
          { kind: 'Answer', bars: numbered(counts, 0), compact: true },
        ],
      };
    }
    case 'rating': {
      const { average, counts } = question;
      return { text: answered, figure: average === null ? undefined : { value: String(average), label: `Average, from 1 to ${counts.length}` }, charts: [{ kind: 'Answer', bars: numbered(counts, 1), compact: true }] };
    }
    case 'single_choice':
      return { text: answered, charts: [{ kind: 'Answer', bars: question.options }] };
    case 'multiple_choice':
      return { text: `${answered} They could choose several, so the percentages can add up to more than 100.`, charts: [{ kind: 'Answer', bars: question.options }] };
    case 'text':
      return { text: `${answered} The texts are in the replies below.`, charts: [] };
  }
}

const numbered = (counts: number[], from: number): Bar[] => counts.map((people, i) => ({ id: String(i), name: String(i + from), people }));
