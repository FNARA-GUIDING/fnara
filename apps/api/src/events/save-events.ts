import type { EventPerson, SdkEvent } from '@fnara/contracts';
import type { Queryable } from '../database.js';
import { addLateEvents } from '../results/summaries.js';
import { saveEventNames } from './names.js';
import { type Progress, saveProgress } from './progress.js';
import { saveSurveys } from './surveys.js';

export interface ReceivedEvent {
  projectId: string;
  person: EventPerson;
  event: SdkEvent;
}

/** An event that was not stored before, with the ids of the database. */
export interface StoredEvent {
  projectId: string;
  endUserId: string;
  /** Null when the project has no such flow, for example because it was deleted. */
  flowId: string | null;
  event: SdkEvent;
}

/**
 * Everything that follows from a group of events, in one transaction: people, events, progress, survey answers, names and results.
 * Rows are always locked in the same order (anonymous people, known people, flows, the rest), so that two groups
 * do not wait for each other.
 */
export async function saveEvents(tx: Queryable, all: ReceivedEvent[]): Promise<void> {
  const people = await savePeople(tx, all);
  // The others are of a project that was deleted, or is being deleted. Its guides are locked too, so leave them out before looking for those.
  const received = all.filter(({ projectId, person }) => people.has(personKey(projectId, person)));
  // The database checks this again, with the time. A client that repeats an id with another time cannot count twice here.
  const events = new Map(received.map((r) => [keyOf(r.projectId, r.event.id), r]));
  const flows = await known(tx, 'flows', received, (event) => ('flowId' in event ? event.flowId : undefined));
  const articles = await known(tx, 'articles', received, (event) => ('articleId' in event ? event.articleId : undefined));

  const rows = [...events.values()].map(({ projectId, person, event }) => {
    const endUserId = people.get(personKey(projectId, person))!;
    // One id that does not exist would make the database refuse the whole group.
    const flowId = 'flowId' in event ? existing(flows, projectId, event.flowId) : null;
    const articleId = 'articleId' in event ? existing(articles, projectId, event.articleId) : null;
    return { projectId, endUserId, flowId, articleId, event };
  });

  const inserted = await tx.query<{ project_id: string; client_event_id: string }>(
    `insert into events (project_id, client_event_id, occurred_at, end_user_id, type, flow_id, article_id, part_id, item_id, name, release_number)
     select project_id, id, at, end_user_id, type, flow_id, article_id, part_id, item_id, name, release from json_to_recordset($1) as r (
       project_id uuid, id uuid, at timestamptz, end_user_id uuid, type event_type, flow_id uuid, article_id uuid,
       part_id text, item_id text, name text, release integer)
     order by project_id, id
     on conflict do nothing returning project_id, client_event_id`,
    [
      JSON.stringify(
        rows.map(({ projectId, endUserId, flowId, articleId, event }) => ({
          project_id: projectId,
          id: event.id,
          at: new Date(event.at),
          end_user_id: endUserId,
          type: event.type,
          flow_id: flowId,
          article_id: articleId,
          ...partOf(event),
          name: event.type === 'custom' ? event.name : null,
          release: event.release,
        })),
      ),
    ],
  );
  const isNew = new Set(inserted.map((row) => keyOf(row.project_id, row.client_event_id)));
  const stored: StoredEvent[] = rows.filter((row) => isNew.has(keyOf(row.projectId, row.event.id)));

  await saveProgress(tx, progressFrom(stored));
  await saveSurveys(tx, stored);
  await saveEventNames(tx, stored);
  await addLateEvents(tx, stored);
}

/**
 * Makes the people that are new, and gives the id of each. Only deleting a project locks out `key share`. That can take minutes,
 * so its events are left out as if it were gone: waiting would hold up the events of every other project.
 */
async function savePeople(tx: Queryable, received: ReceivedEvent[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  const people = new Map(received.map(({ projectId, person }) => [personKey(projectId, person), { projectId, person }]));
  for (const type of ['anonymous', 'known'] as const) {
    const column = type === 'anonymous' ? 'anonymous_id' : 'external_id';
    const group = [...people.values()].filter(({ person }) => person.type === type);
    if (!group.length) continue;
    const rows = await tx.query<{ project_id: string; key: string; id: string }>(
      `insert into end_users (project_id, ${column})
       select p.id, r.key from json_to_recordset($1) as r (project_id uuid, key text) join projects p on p.id = r.project_id
       order by p.id, r.key for key share of p skip locked
       on conflict (project_id, ${column}) do update set last_seen_at = now()
       returning project_id, ${column} as key, coalesce(merged_into, id) as id`,
      [JSON.stringify(group.map(({ projectId, person }) => ({ project_id: projectId, key: person.id })))],
    );
    for (const row of rows) ids.set(personKey(row.project_id, { type, id: row.key }), row.id);
  }
  return ids;
}

/** The ids that exist in their project. Locked, so that they stay until the events are stored. */
async function known(tx: Queryable, table: 'flows' | 'articles', received: ReceivedEvent[], idOf: (event: SdkEvent) => string | undefined): Promise<Set<string>> {
  const wanted = new Map<string, { project_id: string; id: string }>();
  for (const { projectId, event } of received) {
    const id = idOf(event)?.toLowerCase();
    // The contract also allows ids that are no UUID.
    if (id && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) wanted.set(keyOf(projectId, id), { project_id: projectId, id });
  }
  if (!wanted.size) return new Set();
  const rows = await tx.query<{ project_id: string; id: string }>(
    `select t.project_id, t.id from ${table} t join json_to_recordset($1) as r (project_id uuid, id uuid) using (project_id, id)
     order by t.id for key share of t`,
    [JSON.stringify([...wanted.values()])],
  );
  return new Set(rows.map((row) => keyOf(row.project_id, row.id)));
}

const keyOf = (projectId: string, id: string) => `${projectId} ${id.toLowerCase()}`;
const personKey = (projectId: string, person: Pick<EventPerson, 'type' | 'id'>) => `${projectId} ${person.type} ${person.id}`;
const existing = (ids: Set<string>, projectId: string, id: string) => (ids.has(keyOf(projectId, id)) ? id.toLowerCase() : null);

/** `part_id` and `item_id`, as the table explains them. */
function partOf(event: SdkEvent): { part_id?: string; item_id?: string } {
  switch (event.type) {
    case 'step_viewed':
    case 'guide_dismissed':
    case 'guide_lost':
      return { part_id: event.stepId };
    case 'checklist_item_completed':
      return { part_id: event.itemId };
    case 'hotspot_opened':
      return { part_id: event.hotspotId };
    case 'survey_answered':
      return { part_id: event.questionId };
    case 'resource_clicked':
      return { part_id: event.sectionId, item_id: event.itemId };
    default:
      return {};
  }
}

/** One entry for each person and flow, from the events that say something about progress. */
export function progressFrom(stored: StoredEvent[]): Progress[] {
  const all = new Map<string, Progress>();
  for (const { projectId, endUserId, flowId, event } of [...stored].sort((a, b) => a.event.at - b.event.at)) {
    if (!flowId || !['guide_shown', 'step_viewed', 'guide_completed', 'guide_dismissed', 'checklist_item_completed'].includes(event.type)) continue;
    const at = new Date(event.at);
    const key = `${endUserId} ${flowId}`;
    let progress = all.get(key);
    if (!progress) {
      progress = { projectId, endUserId, flowId, state: 'started', stepId: null, completedItems: [], timesShown: 0, firstShownAt: at, lastShownAt: at, finishedAt: null };
      all.set(key, progress);
    }
    if (event.type === 'guide_shown') progress.timesShown++;
    if (event.type === 'guide_shown' || event.type === 'step_viewed') progress.lastShownAt = at;
    if (event.type === 'step_viewed') progress.stepId = event.stepId;
    if (event.type === 'checklist_item_completed') progress.completedItems.push(event.itemId);
    if (event.type === 'guide_dismissed' && progress.state === 'started') progress.state = 'dismissed';
    if (event.type === 'guide_completed') {
      progress.state = 'completed';
      progress.finishedAt ??= at;
    }
  }
  return [...all.values()];
}
