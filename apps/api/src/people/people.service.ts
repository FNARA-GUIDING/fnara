import { Injectable } from '@nestjs/common';
import type {
  AttributeDefinition,
  EventDefinition,
  PeopleFilters,
  PeoplePage,
  PeopleQuery,
  PeopleTab,
  PersonActivity,
  PersonGuide,
  PersonProfile,
  PersonSummary,
  PersonSurvey,
} from '@fnara/contracts';
import { Database } from '../database.js';
import { EventWriter } from '../events/event-writer.js';
import { lockSubjects } from '../events/people.js';
import { ApiError } from '../http/api-error.js';
import { CSV_START, csvLine } from '../http/csv.js';
import { keepProject } from '../releases/release-requests.js';
import { matchPeople, TABS } from './people-filter.js';

const PAGE_SIZE = 50;
const ACTIVITY_SIZE = 50;
const EXPORT_BATCH = 1_000;

const SUMMARY = `
  p.id, case when p.external_id is null then 'anonymous' else 'known' end as type, coalesce(p.external_id, p.anonymous_id) as "externalId",
  p.traits, p.first_seen_at as "firstSeenAt", p.last_seen_at as "lastSeenAt",
  (select count(*)::int from flow_progress f where f.project_id = p.project_id and f.end_user_id = p.id and f.state = 'completed') as "guidesCompleted"`;

/** The people of a project. Someone who was merged into a known person is not found: that person has everything of theirs. */
@Injectable()
export class PeopleService {
  constructor(
    private readonly db: Database,
    private readonly writer: EventWriter,
  ) {}

  async list(projectId: string, { tab = 'all', page = 1, ...filters }: PeopleQuery): Promise<PeoplePage> {
    const values: unknown[] = [];
    const matches = matchPeople(projectId, filters, values);
    const counts = Object.entries(TABS).map(([name, sql]) => `count(*) filter (where ${sql})::int as "${name}"`);
    // Everybody is read once, for the counts and the page together.
    const [found] = await this.db.query<Record<PeopleTab, number> & { ids: string[] }>(
      `with p as materialized (select p.id, p.first_seen_at, p.last_seen_at from end_users p where ${matches})
       select ${counts.join(', ')},
         array(select p.id from p where ${TABS[tab]} order by p.last_seen_at desc, p.id limit ${PAGE_SIZE} offset $${values.push((page - 1) * PAGE_SIZE)}) as ids
       from p`,
      values,
    );
    const { ids, ...perTab } = found!;
    return { people: await this.byIds(projectId, ids), pageSize: PAGE_SIZE, counts: perTab };
  }

  attributes(projectId: string): Promise<AttributeDefinition[]> {
    return this.db.query('select name, type from attribute_definitions where project_id = $1 order by lower(name), name', [projectId]);
  }

  events(projectId: string): Promise<EventDefinition[]> {
    return this.db.query('select name from event_definitions where project_id = $1 order by lower(name), name', [projectId]);
  }

  /** The file in parts, for any number of people. A column for each attribute. What fails before the first part throws here. */
  async export(projectId: string, { tab = 'all', ...filters }: PeopleFilters): Promise<AsyncGenerator<string>> {
    const values: unknown[] = [];
    const [names, rows] = await Promise.all([
      this.attributes(projectId).then((attributes) => attributes.map(({ name }) => name)),
      this.db.query<{ id: string }>(
        `select p.id from end_users p where ${matchPeople(projectId, filters, values)} and ${TABS[tab]} order by p.last_seen_at desc, p.id`,
        values,
      ),
    ]);
    return this.csv(projectId, names, rows.map(({ id }) => id));
  }

  private async *csv(projectId: string, names: string[], ids: string[]): AsyncGenerator<string> {
    yield CSV_START + csvLine(['User id', 'Signed in', 'First seen', 'Last seen', 'Guides completed', ...names]);
    for (let from = 0; from < ids.length; from += EXPORT_BATCH) {
      const people = await this.byIds(projectId, ids.slice(from, from + EXPORT_BATCH));
      yield people
        .map(({ externalId, type, firstSeenAt, lastSeenAt, guidesCompleted, traits }) => {
          const own = new Map(Object.entries(traits));
          return csvLine([externalId, type === 'known' ? 'yes' : 'no', iso(firstSeenAt), iso(lastSeenAt), guidesCompleted, ...names.map((name) => own.get(name))]);
        })
        .join('');
    }
  }

  async profile(projectId: string, id: string): Promise<PersonProfile> {
    // What they did a moment ago may still be waiting.
    await this.writer.flushSoon();
    const [person] = await this.byIds(projectId, [id]);
    if (!person) throw noPerson();
    const [guides, surveys, activity] = await Promise.all([this.guides(projectId, id), this.surveys(projectId, id), this.activity(projectId, id)]);
    return { ...person, guides, surveys, activity };
  }

  /** The guide starts from nothing for this person. Their events and answers stay: they are results. */
  async resetGuide(projectId: string, id: string, guideId: string): Promise<void> {
    // Or what waits would bring the progress back.
    await this.writer.flushSoon();
    const [found] = await this.db.query<{ guide: boolean }>(
      `select exists (select from flows where project_id = $1 and id = $3) as guide from end_users where project_id = $1 and id = $2 and merged_into is null`,
      [projectId, id, guideId],
    );
    if (!found) throw noPerson();
    if (!found.guide) throw noGuide();
    await this.db.query('delete from flow_progress where project_id = $1 and end_user_id = $2 and flow_id = $3', [projectId, id, guideId]);
  }

  /** The person and all that hangs on them, with the anonymous people they were before. If they come back, they are new. */
  async delete(projectId: string, id: string): Promise<void> {
    // Or what waits would make them again.
    await this.writer.flushSoon();
    await this.db.transactionWithRetry(async (tx) => {
      await keepProject(tx, projectId);
      // In the order of `saveEvents`: anonymous people, the known one, guides, the rest.
      await tx.query('select id from end_users where project_id = $1 and merged_into = $2 order by anonymous_id for update', [projectId, id]);
      const [person] = await tx.query('select id from end_users where project_id = $1 and id = $2 and merged_into is null for update', [projectId, id]);
      if (!person) throw noPerson();
      await lockSubjects(tx, id);
      await tx.query('delete from end_users where project_id = $1 and id = $2', [projectId, id]);
    });
  }

  /** In the order of `ids`. */
  private byIds(projectId: string, ids: string[]): Promise<PersonSummary[]> {
    return this.db.query<PersonSummary>(
      `select ${SUMMARY} from unnest($2::uuid[]) with ordinality as wanted (id, position) join end_users p on p.id = wanted.id
       where p.project_id = $1 and p.merged_into is null order by wanted.position`,
      [projectId, ids],
    );
  }

  private guides(projectId: string, id: string): Promise<PersonGuide[]> {
    return this.db.query<PersonGuide>(
      `select i.id, i.name, f.type, i.stage, case when p.flow_id is not null then json_build_object(
         'state', p.state, 'stepId', p.step_id, 'completedItems', p.completed_items, 'timesShown', p.times_shown,
         'firstShownAt', p.first_shown_at, 'lastShownAt', p.last_shown_at, 'completedAt', p.finished_at) end as progress
       from content_items i
       join flows f on f.project_id = i.project_id and f.id = i.id
       left join flow_progress p on p.end_user_id = $2 and p.flow_id = i.id
       where i.project_id = $1 and (p.flow_id is not null or i.stage in ('published', 'paused'))
       order by p.last_shown_at desc nulls last, lower(i.name), i.id`,
      [projectId, id],
    );
  }

  private surveys(projectId: string, id: string): Promise<PersonSurvey[]> {
    return this.db.query<PersonSurvey>(
      `select r.id, r.flow_id as "guideId", i.name as "guideName", r.started_at as "startedAt", r.completed_at as "completedAt",
         (select coalesce(json_agg(json_build_object('questionId', a.question_id, 'answer', a.answer, 'question', (
             select q from content_versions v, jsonb_array_elements(v.body #> '{content,questions}') q
             where v.project_id = r.project_id and v.item_id = r.flow_id and q ->> 'id' = a.question_id order by v.number desc limit 1
           )) order by a.answered_at, a.question_id), '[]')
          from survey_answers a where a.project_id = r.project_id and a.response_id = r.id) as answers
       from survey_responses r join content_items i on i.project_id = r.project_id and i.id = r.flow_id
       where r.project_id = $1 and r.end_user_id = $2 order by r.started_at desc, r.id`,
      [projectId, id],
    );
  }

  private activity(projectId: string, id: string): Promise<PersonActivity[]> {
    return this.db.query<PersonActivity>(
      `select e.client_event_id as id, e.type, e.occurred_at as at, e.part_id as "partId", e.name,
         case when i.id is not null then json_build_object('id', i.id, 'name', i.name) end as item
       from (select * from events where project_id = $1 and end_user_id = $2 order by occurred_at desc, client_event_id limit ${ACTIVITY_SIZE}) e
       left join content_items i on i.project_id = $1 and i.id = coalesce(e.flow_id, e.article_id)
       order by e.occurred_at desc, e.client_event_id`,
      [projectId, id],
    );
  }
}

/** The database gives dates, which become text only in a JSON answer. */
const iso = (date: string | Date) => new Date(date).toISOString();

export const noPerson = () => new ApiError('not_found', 'This person does not exist. They may have been deleted.');
export const noGuide = () => new ApiError('not_found', 'This guide does not exist. It may have been deleted.');
