import type { FlowProgress, ProgressState } from '@fnara/contracts';
import type { Queryable } from '../database.js';

/** More than a checklist can have. The ids come from the browser, so the list must not grow forever. */
const MAX_ITEMS = 50;

export interface Progress {
  projectId: string;
  endUserId: string;
  flowId: string;
  state: ProgressState;
  stepId: string | null;
  completedItems: string[];
  timesShown: number;
  firstShownAt: Date;
  lastShownAt: Date;
  finishedAt: Date | null;
}

/** Adds to what is stored. Never goes backwards: `completed` wins over `dismissed`, and that over `started`. One entry for each person and flow. */
export async function saveProgress(tx: Queryable, progress: Progress[]): Promise<void> {
  if (!progress.length) return;
  const items = (list: string) => `array(select distinct i from unnest(${list}) i limit ${MAX_ITEMS})`;
  await tx.query(
    `insert into flow_progress as f
       (project_id, end_user_id, flow_id, state, step_id, completed_items, times_shown, first_shown_at, last_shown_at, finished_at)
     select "projectId", "endUserId", "flowId", state, "stepId", ${items('"completedItems"')}, "timesShown", "firstShownAt", "lastShownAt", "finishedAt"
     from json_to_recordset($1) as r (
       "projectId" uuid, "endUserId" uuid, "flowId" uuid, state progress_state, "stepId" text, "completedItems" text[],
       "timesShown" integer, "firstShownAt" timestamptz, "lastShownAt" timestamptz, "finishedAt" timestamptz)
     order by "endUserId", "flowId"
     on conflict (end_user_id, flow_id) do update set
       state = case
         when 'completed' in (f.state, excluded.state) then 'completed'::progress_state
         when 'dismissed' in (f.state, excluded.state) then 'dismissed'::progress_state
         else 'started'::progress_state end,
       step_id = case when excluded.last_shown_at >= f.last_shown_at
         then coalesce(excluded.step_id, f.step_id) else coalesce(f.step_id, excluded.step_id) end,
       completed_items = ${items('f.completed_items || excluded.completed_items')},
       times_shown = f.times_shown + excluded.times_shown,
       first_shown_at = least(f.first_shown_at, excluded.first_shown_at),
       last_shown_at = greatest(f.last_shown_at, excluded.last_shown_at),
       finished_at = least(f.finished_at, excluded.finished_at)`,
    [JSON.stringify(progress)],
  );
}

export async function readProgress(tx: Queryable, endUserId: string): Promise<FlowProgress[]> {
  const rows = await tx.query<Omit<FlowProgress, 'lastShownAt'> & { lastShownAt: Date }>(
    `select flow_id as "flowId", state, step_id as "stepId", completed_items as "completedItems", times_shown as "timesShown", last_shown_at as "lastShownAt"
     from flow_progress where end_user_id = $1 order by last_shown_at desc`,
    [endUserId],
  );
  return rows.map((row) => ({ ...row, lastShownAt: row.lastShownAt.getTime() }));
}

/** Everything one person did now belongs to another. */
export async function moveProgress(tx: Queryable, from: string, to: string): Promise<void> {
  const moved = await tx.query<Progress>(
    `delete from flow_progress where end_user_id = $1
     returning project_id as "projectId", flow_id as "flowId", state, step_id as "stepId", completed_items as "completedItems",
       times_shown as "timesShown", first_shown_at as "firstShownAt", last_shown_at as "lastShownAt", finished_at as "finishedAt"`,
    [from],
  );
  await saveProgress(tx, moved.map((progress) => ({ ...progress, endUserId: to })));
}
