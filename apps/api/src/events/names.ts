import type { Traits, TraitValue } from '@fnara/contracts';
import type { Queryable } from '../database.js';
import type { StoredEvent } from './save-events.js';

/** For each project. The names come from the browser, so the lists must not grow forever. */
const MAX_NAMES = 1_000;

/**
 * Names for the audience editor. A name seen in the last hour is left alone: everyone sends the same few,
 * and writers would wait for each other on those rows.
 */
export async function saveEventNames(tx: Queryable, stored: StoredEvent[]): Promise<void> {
  const names = stored.flatMap(({ projectId, event }) => (event.type === 'custom' ? [{ project_id: projectId, name: event.name }] : []));
  if (!names.length) return;
  await tx.query(
    `insert into event_definitions (project_id, name)
     select distinct r.project_id, r.name from json_to_recordset($1) as r (project_id uuid, name text)
     left join event_definitions d using (project_id, name)
     where d.last_seen_at < now() - interval '1 hour'
       or (d.name is null and (select count(*) from event_definitions c where c.project_id = r.project_id) < ${MAX_NAMES})
     order by 1, 2
     on conflict (project_id, name) do update set last_seen_at = now()`,
    [JSON.stringify(names)],
  );
}

/** Leaves a project alone that is being deleted, like `savePeople`. */
export async function saveTraitNames(tx: Queryable, projectId: string, traits: Traits): Promise<void> {
  const names = Object.entries(traits).flatMap(([name, value]) => (value === null ? [] : [{ name, type: typeOf(value) }]));
  if (!names.length) return;
  // The type is the one seen last.
  await tx.query(
    `insert into attribute_definitions (project_id, name, type)
     select p.id, r.name, r.type from json_to_recordset($2) as r (name text, type attribute_type)
     join projects p on p.id = $1
     left join attribute_definitions d on d.project_id = p.id and d.name = r.name
     where d.last_seen_at < now() - interval '1 hour' or d.type <> r.type
       or (d.name is null and (select count(*) from attribute_definitions c where c.project_id = p.id) < ${MAX_NAMES})
     order by 2 for key share of p skip locked
     on conflict (project_id, name) do update set type = excluded.type, last_seen_at = now()`,
    [projectId, JSON.stringify(names)],
  );
}

/** An ISO date, or a date-time with a zone: what the rules can compare. */
const DATE = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d))?$/;

export function typeOf(value: Exclude<TraitValue, null>): 'text' | 'number' | 'boolean' | 'date' {
  if (typeof value !== 'string') return typeof value === 'number' ? 'number' : 'boolean';
  return DATE.test(value) && !Number.isNaN(Date.parse(value)) ? 'date' : 'text';
}
