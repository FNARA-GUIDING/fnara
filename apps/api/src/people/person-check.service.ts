import { Injectable } from '@nestjs/common';
import type { FlowHistory, FlowType, GuideDraft, GuideStage, PersonCheck, Release, Traits } from '@fnara/contracts';
import type { Situation } from '@fnara/targeting';
import { Database } from '../database.js';
import { EventWriter } from '../events/event-writer.js';
import { ApiError } from '../http/api-error.js';
import { loadSettings } from '../releases/live-content.js';
import { assemble } from '../releases/release-builder.js';
import { ReleaseFiles } from '../releases/release-files.js';
import { checkGuide, checkLive, overall, visitStart } from './check-guide.js';
import { noGuide, noPerson } from './people.service.js';

interface GuideRow {
  id: string;
  name: string;
  type: FlowType;
  stage: GuideStage;
  body: GuideDraft;
}

/** Answers "why did this person not see the guide?" for a page they would open now. */
@Injectable()
export class PersonCheckService {
  constructor(
    private readonly db: Database,
    private readonly writer: EventWriter,
    private readonly files: ReleaseFiles,
  ) {}

  async check(projectId: string, personId: string, guideId: string, url?: string): Promise<PersonCheck> {
    // What the person did a moment ago may still be waiting.
    await this.writer.flushSoon();
    const [[person], [guide], release] = await Promise.all([
      this.db.query<{ traits: Traits; lastSeenAt: Date }>(
        'select traits, last_seen_at as "lastSeenAt" from end_users where project_id = $1 and id = $2 and merged_into is null',
        [projectId, personId],
      ),
      this.db.query<GuideRow>(
        `select i.id, i.name, f.type, i.stage, coalesce(v.body, i.draft) as body
         from content_items i join flows f on f.project_id = i.project_id and f.id = i.id left join content_versions v on v.id = i.live_version_id
         where i.project_id = $1 and i.id = $2`,
        [projectId, guideId],
      ),
      this.liveRelease(projectId),
    ]);
    if (!person) throw noPerson();
    if (!guide) throw noGuide();

    const inRelease = release?.flows.some(({ id }) => id === guide.id) ?? false;
    const checked = inRelease ? release! : await this.withGuide(projectId, release, guide);
    const situation = await this.situation(projectId, personId, person);
    const { checks, first } = checkGuide(checked, guide.id, { ...situation, url });
    const all = [checkLive(inRelease, guide.stage), ...checks];

    const { trigger } = checked.flows.find(({ id }) => id === guide.id)!.targeting;
    const [firstGuides, lastEventAt] = await Promise.all([
      this.names(projectId, first),
      trigger.type === 'event' ? this.lastEventAt(projectId, personId, trigger.name) : null,
    ]);
    const { id, name, type, stage } = guide;
    return { guide: { id, name, type, stage }, result: overall(all), checks: all, first: firstGuides, lastEventAt };
  }

  /** The file that websites have. It can be older than what is live in the dashboard: after a failed build, or a step back. */
  private async liveRelease(projectId: string): Promise<Release | undefined> {
    const [live] = await this.db.query<{ key: string }>(
      'select r.storage_key as key from projects p join releases r on r.id = p.live_release_id where p.id = $1',
      [projectId],
    );
    if (!live) return undefined;
    const file = await this.files.read(live.key);
    if (!file) throw new ApiError('unavailable', undefined, { cause: new Error(`The release file ${live.key} is missing`) });
    return file;
  }

  /** A guide that websites do not have is checked too, as if it went live like it is now. */
  private async withGuide(projectId: string, release: Release | undefined, { id, name, type, body }: GuideRow): Promise<Release> {
    const guide = { id, name, type, body, version: 1, translations: {} };
    const alone = assemble({ ...(await loadSettings(this.db, projectId)), guides: [guide], updates: [], articles: [], collections: [] }, 1);
    return release ? { ...release, flows: [...release.flows, ...alone.flows] } : alone;
  }

  /** The person opens a page now. Like the SDK, but from what the server knows: it is told about events, not about every page. */
  private async situation(projectId: string, personId: string, { traits, lastSeenAt }: { traits: Traits; lastSeenAt: Date }): Promise<Omit<Situation, 'url'>> {
    const now = Date.now();
    const [progress, active] = await Promise.all([
      this.db.query<{ flowId: string; state: FlowHistory['state']; shownAt: Date; endedAt: Date | null }>(
        `select f.flow_id as "flowId", f.state, f.last_shown_at as "shownAt",
           coalesce((select max(e.occurred_at) from events e where e.project_id = f.project_id and e.end_user_id = f.end_user_id and e.flow_id = f.flow_id
             and e.type in ('guide_completed', 'guide_dismissed')), f.finished_at) as "endedAt"
         from flow_progress f where f.project_id = $1 and f.end_user_id = $2`,
        [projectId, personId],
      ),
      this.db.query<{ at: Date }>(
        `select occurred_at as at from events where project_id = $1 and end_user_id = $2 and occurred_at between now() - interval '1 day' and now()
         order by occurred_at desc limit 1000`,
        [projectId, personId],
      ),
    ]);
    const history = progress.map(({ flowId, state, shownAt, endedAt }) => [flowId, { state, shownAt: shownAt.getTime(), ...(endedAt && { endedAt: endedAt.getTime() }) }]);
    const times = [lastSeenAt, ...active.map(({ at }) => at)].map((time) => time.getTime()).sort((a, b) => b - a);
    return { cause: { type: 'page_load' }, traits, now, pageAt: now, visitAt: visitStart(times, now), history: Object.fromEntries(history) as Situation['history'] };
  }

  private async lastEventAt(projectId: string, personId: string, name: string): Promise<string | null> {
    const [last] = await this.db.query<{ at: Date | null }>(
      `select max(occurred_at) as at from events where project_id = $1 and end_user_id = $2 and type = 'custom' and name = $3`,
      [projectId, personId, name],
    );
    return last?.at?.toISOString() ?? null;
  }

  private async names(projectId: string, ids: string[]): Promise<{ id: string; name: string }[]> {
    if (!ids.length) return [];
    return this.db.query('select id, name from content_items where project_id = $1 and id = any($2) order by array_position($2, id)', [projectId, ids]);
  }
}
