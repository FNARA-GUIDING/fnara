import { Injectable } from '@nestjs/common';
import type { FlowType, SurveyAnswer, SurveyQuestion, SurveyReplies, SurveyReply } from '@fnara/contracts';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { toCsv } from './csv.js';
import { named } from './parts.js';

const PAGE = 50;
const EXPORT_PAGE = 1_000;

interface Row extends Omit<SurveyReply, 'person' | 'answers' | 'startedAt' | 'completedAt'> {
  personId: string;
  externalId: string | null;
  startedAt: Date;
  completedAt: Date | null;
  /** Pairs of question and answer. */
  answers: [string, SurveyAnswer][];
  /** Where the next page goes on. */
  cursor: string;
}

export interface KnownQuestion {
  id: string;
  title: string;
  /** Option id to label. */
  options: Map<string, string>;
}

@Injectable()
export class SurveyRepliesService {
  constructor(private readonly db: Database) {}

  async page(projectId: string, flowId: string, after?: string): Promise<SurveyReplies> {
    const questions = await this.questions(projectId, flowId);
    const rows = await this.rows(projectId, flowId, PAGE + 1, after);
    const shown = rows.slice(0, PAGE);
    return { replies: shown.map((row) => toReply(row, questions)), next: rows.length > PAGE ? shown.at(-1)!.cursor : null };
  }

  /** Every reply, one line each. Read page by page, so that a long list does not fill the memory. */
  async csv(projectId: string, flowId: string): Promise<AsyncGenerator<string>> {
    // Before the first line is sent, so that a missing guide is still answered with 404.
    const questions = await this.questions(projectId, flowId);
    return this.lines(projectId, flowId, questions);
  }

  private async *lines(projectId: string, flowId: string, questions: KnownQuestion[]): AsyncGenerator<string> {
    // The mark tells Excel that this is UTF-8.
    yield `\uFEFF${toCsv(['Person', 'Started', 'Completed', ...questions.map(({ title }) => title)])}`;
    let after: string | undefined;
    do {
      const rows = await this.rows(projectId, flowId, EXPORT_PAGE, after);
      const lines = rows.map((row) => {
        const { person, startedAt, completedAt, answers } = toReply(row, questions);
        const byQuestion = new Map(answers.map(({ questionId, answer }) => [questionId, answer]));
        return toCsv([person.externalId ?? `Anonymous ${person.id}`, startedAt, completedAt ?? '', ...questions.map(({ id }) => byQuestion.get(id) ?? '')]);
      });
      if (lines.length) yield lines.join('');
      after = rows.length === EXPORT_PAGE ? rows.at(-1)!.cursor : undefined;
    } while (after);
  }

  private rows(projectId: string, flowId: string, limit: number, after?: string): Promise<Row[]> {
    const [micros, id] = after?.split('_') ?? [];
    return this.db.query<Row>(
      `select r.id, r.end_user_id as "personId", u.external_id as "externalId", r.started_at as "startedAt", r.completed_at as "completedAt",
         (extract(epoch from r.started_at) * 1000000)::bigint || '_' || r.id as cursor,
         (select coalesce(json_agg(json_build_array(a.question_id, a.answer)), '[]') from survey_answers a where a.project_id = r.project_id and a.response_id = r.id) as answers
       from survey_responses r join end_users u on u.project_id = r.project_id and u.id = r.end_user_id
       where r.project_id = $1 and r.flow_id = $2
         and ($3::bigint is null or (r.started_at, r.id) < ('epoch'::timestamptz + $3::bigint * interval '1 microsecond', $4::uuid))
       order by r.started_at desc, r.id desc limit $5`,
      [projectId, flowId, micros, id, limit],
    );
  }

  private async questions(projectId: string, flowId: string): Promise<KnownQuestion[]> {
    const [guide] = await this.db.query<{ type: FlowType; versions: SurveyQuestion[][] | null }>(
      `select f.type, (
         select json_agg(v.body -> 'content' -> 'questions' order by v.id is not distinct from i.live_version_id desc, v.number desc)
         from content_versions v where v.item_id = i.id) as versions
       from content_items i join flows f on f.project_id = i.project_id and f.id = i.id where i.project_id = $1 and i.id = $2`,
      [projectId, flowId],
    );
    if (guide?.type !== 'survey') throw new ApiError('not_found', 'This survey does not exist. It may have been deleted.');
    return knownQuestions(guide.versions ?? []);
  }
}

/** Every question that was ever published, with its latest words: those of the first version that has it. */
export function knownQuestions(versions: SurveyQuestion[][]): KnownQuestion[] {
  const known = new Map<string, KnownQuestion>();
  for (const questions of versions) {
    const names = named('Question', questions, ({ title }) => title);
    questions.forEach((question, i) => {
      if (!known.has(question.id)) known.set(question.id, { id: question.id, title: names[i]!.name, options: new Map() });
      const { options } = known.get(question.id)!;
      for (const { id, label } of 'options' in question ? question.options : []) if (!options.has(id)) options.set(id, label);
    });
  }
  return [...known.values()];
}

function toReply({ id, personId, externalId, startedAt, completedAt, answers }: Row, questions: KnownQuestion[]): SurveyReply {
  const given = new Map(answers);
  return {
    id,
    person: { id: personId, externalId },
    startedAt: startedAt.toISOString(),
    completedAt: completedAt?.toISOString() ?? null,
    // The browser can send ids that no version has. Those are left out.
    answers: questions.flatMap(({ id: questionId, title, options }) => {
      const answer = given.get(questionId);
      if (answer === undefined) return [];
      return [{ questionId, question: title, answer: [answer].flat().map((value) => options.get(String(value)) ?? String(value)).join(', ') }];
    }),
  };
}
