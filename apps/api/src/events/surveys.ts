import type { Queryable } from '../database.js';
import type { StoredEvent } from './save-events.js';

/** Answers come one by one and go to the person's open response. Completing the survey closes it. */
export async function saveSurveys(tx: Queryable, stored: StoredEvent[]): Promise<void> {
  // By person, survey and question: the last answer counts.
  const answers = new Map<string, { project_id: string; flow_id: string; end_user_id: string; question_id: string; answer: unknown; at: Date }>();
  const completed: { flow_id: string; end_user_id: string; at: Date }[] = [];
  for (const { projectId, endUserId, flowId, event } of [...stored].sort((a, b) => a.event.at - b.event.at)) {
    if (!flowId) continue;
    const row = { flow_id: flowId, end_user_id: endUserId, at: new Date(event.at) };
    if (event.type === 'guide_completed') completed.push(row);
    if (event.type === 'survey_answered') {
      answers.set(`${endUserId} ${flowId} ${event.questionId}`, { ...row, project_id: projectId, question_id: event.questionId, answer: event.answer });
    }
  }

  if (answers.size) {
    const values = JSON.stringify([...answers.values()]);
    await tx.query(
      `insert into survey_responses as s (project_id, flow_id, end_user_id, started_at)
       select r.project_id, r.flow_id, r.end_user_id, min(r.at)
       from json_to_recordset($1) as r (project_id uuid, flow_id uuid, end_user_id uuid, at timestamptz)
       join flows f on f.id = r.flow_id and f.type = 'survey'
       group by 1, 2, 3 order by 3, 2
       on conflict (flow_id, end_user_id) where completed_at is null do update set started_at = least(s.started_at, excluded.started_at)`,
      [values],
    );
    await tx.query(
      `insert into survey_answers as a (project_id, response_id, question_id, answer, answered_at)
       select s.project_id, s.id, r.question_id, r.answer, r.at
       from json_to_recordset($1) as r (flow_id uuid, end_user_id uuid, question_id text, answer jsonb, at timestamptz)
       join survey_responses s on s.flow_id = r.flow_id and s.end_user_id = r.end_user_id and s.completed_at is null
       order by s.id, r.question_id
       on conflict (response_id, question_id) do update set answer = excluded.answer, answered_at = excluded.answered_at
         where excluded.answered_at >= a.answered_at`,
      [values],
    );
  }
  if (completed.length) {
    await tx.query(
      `update survey_responses s set completed_at = greatest(r.at, s.started_at)
       from (select flow_id, end_user_id, max(at) as at from json_to_recordset($1) as r (flow_id uuid, end_user_id uuid, at timestamptz) group by 1, 2) r
       where s.flow_id = r.flow_id and s.end_user_id = r.end_user_id and s.completed_at is null`,
      [JSON.stringify(completed)],
    );
  }
}

/** Everything one person answered now belongs to another. */
export async function moveSurveys(tx: Queryable, from: string, to: string): Promise<void> {
  // Both can have an open response to the same survey, and there may be only one: the answers go into the other's.
  await tx.query(
    `insert into survey_answers as a (project_id, response_id, question_id, answer, answered_at)
     select theirs.project_id, theirs.id, answers.question_id, answers.answer, answers.answered_at
     from survey_responses mine
     join survey_responses theirs on theirs.flow_id = mine.flow_id and theirs.end_user_id = $2 and theirs.completed_at is null
     join survey_answers answers on answers.response_id = mine.id
     where mine.end_user_id = $1 and mine.completed_at is null
     on conflict (response_id, question_id) do update set answer = excluded.answer, answered_at = excluded.answered_at
       where excluded.answered_at >= a.answered_at`,
    [from, to],
  );
  await tx.query(
    `delete from survey_responses mine using survey_responses theirs
     where mine.end_user_id = $1 and mine.completed_at is null
       and theirs.flow_id = mine.flow_id and theirs.end_user_id = $2 and theirs.completed_at is null`,
    [from, to],
  );
  await tx.query('update survey_responses set end_user_id = $2 where end_user_id = $1', [from, to]);
}
