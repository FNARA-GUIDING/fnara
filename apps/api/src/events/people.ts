import { Injectable } from '@nestjs/common';
import type { FlowProgress, Traits } from '@fnara/contracts';
import { MAX_TRAITS } from '@fnara/contracts/schemas';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { holdSummaries, moveSummaries } from '../results/summaries.js';
import { cleanText } from './clean-text.js';
import { saveTraitNames } from './names.js';
import { moveProgress, readProgress } from './progress.js';
import { moveSurveys } from './surveys.js';

@Injectable()
export class People {
  constructor(private readonly db: Database) {}

  /** Stores the traits, moves what the anonymous person did to the known one, and gives their progress. */
  async identify(projectId: string, externalId: string, anonymousId: string | undefined, given: Traits = {}): Promise<FlowProgress[]> {
    // Names are not cleaned while the body is read.
    const traits = Object.fromEntries(Object.entries(given).map(([name, value]) => [cleanText(name), value]));
    const progress = await this.db.transactionWithRetry(async (tx) => {
      // Only deleting the project locks out `key share`. That can take minutes: visitors who wait for it would use up the connections of every other project.
      const [project] = await tx.query('select id from projects where id = $1 for key share skip locked', [projectId]);
      if (!project) throw new ApiError('not_found', 'This workspace was deleted.');
      // Anonymous first, like `saveEvents`. Made when it does not exist yet, so that its late events find the known person.
      const anonymous = anonymousId === undefined ? undefined : await this.lock(tx, 'anonymous_id', projectId, anonymousId);
      const person = await this.lock(tx, 'external_id', projectId, externalId);
      await tx.query('update end_users set traits = $2 where id = $1 and traits <> $2', [person.id, JSON.stringify(merged(person.traits, traits))]);
      // Once and for good: with the anonymous id of someone else, nobody can take over what they did after they signed in.
      if (anonymous && !anonymous.merged_into) await merge(tx, projectId, anonymous.id, person.id);
      return readProgress(tx, person.id);
    });
    // Apart, because many people share these rows.
    await saveTraitNames(this.db, projectId, traits);
    return progress;
  }

  /** The person's row, made if needed. Others who write for them wait until this transaction ends. */
  private async lock(tx: Queryable, column: 'anonymous_id' | 'external_id', projectId: string, value: string) {
    const [row] = await tx.query<{ id: string; traits: Traits; merged_into: string | null }>(
      `insert into end_users (project_id, ${column}) values ($1, $2)
       on conflict (project_id, ${column}) do update set last_seen_at = now() returning id, traits, merged_into`,
      [projectId, value],
    );
    return row!;
  }
}

/** `null` removes a trait. Over the limit, new names are left out: calls that each add a few must not add up forever. */
export function merged(current: Traits, given: Traits): Traits {
  const traits = new Map(Object.entries(current));
  for (const [name, value] of Object.entries(given)) if (value === null) traits.delete(name);
  for (const [name, value] of Object.entries(given)) if (value !== null && (traits.has(name) || traits.size < MAX_TRAITS)) traits.set(name, value);
  return Object.fromEntries(traits);
}

/** The anonymous row stays and points at the known person, so that events which arrive later are theirs too. */
async function merge(tx: Queryable, projectId: string, from: string, to: string): Promise<void> {
  await lockSubjects(tx, from);
  await holdSummaries(tx, projectId);
  await tx.query(
    `update end_users p set first_seen_at = least(p.first_seen_at, a.first_seen_at) from end_users a where p.id = $2 and a.id = $1`,
    [from, to],
  );
  await tx.query('update end_users set merged_into = $2 where id = $1', [from, to]);
  await tx.query('update events e set end_user_id = $2 from end_users p where p.id = $1 and e.project_id = p.project_id and e.end_user_id = p.id', [from, to]);
  await moveProgress(tx, from, to);
  await moveSurveys(tx, from, to);
  await moveSummaries(tx, from, to);
  // One opinion for each person. The known one's own stays.
  for (const [table, subject] of [['article_feedback', 'article_id'], ['update_reactions', 'update_id']]) {
    await tx.query(
      `delete from ${table} a using ${table} k where a.end_user_id = $1 and k.end_user_id = $2 and k.${subject} = a.${subject}`,
      [from, to],
    );
    await tx.query(`update ${table} set end_user_id = $2 where end_user_id = $1`, [from, to]);
  }
}

/**
 * What the person's rows are about, locked before those rows change, in the order of `saveEvents`: flows, then the rest.
 * Deleting a guide locks the flow first and its rows after that, so the other way round would be a deadlock.
 */
async function lockSubjects(tx: Queryable, person: string): Promise<void> {
  for (const [table, column, rows] of [
    ['flows', 'flow_id', ['events', 'flow_progress', 'survey_responses', 'guide_person_days']],
    ['articles', 'article_id', ['events', 'article_feedback']],
    ['product_updates', 'update_id', ['update_reactions']],
  ] as const) {
    // With the project, because the indexes start with it.
    const ids = rows.map((name) => `select r.${column} from ${name} r join end_users p on p.project_id = r.project_id and p.id = r.end_user_id where p.id = $1`);
    await tx.query(`select id from ${table} where id in (${ids.join(' union ')}) order by id for key share`, [person]);
  }
}
