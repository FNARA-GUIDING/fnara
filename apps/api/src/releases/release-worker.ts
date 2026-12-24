import { type BeforeApplicationShutdown, Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ZodError } from 'zod';
import { ArticleFiles } from '../articles/article-files.js';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { Storage } from '../storage.js';
import { loadLiveContent } from './live-content.js';
import { contentProblems } from './publish-checks.js';
import { buildRelease, type LiveContent } from './release-builder.js';
import { ReleaseFiles } from './release-files.js';
import { lockProject } from './release-requests.js';

/** How often to look for work. 0: never by itself. */
export const RELEASE_POLL_MS = Symbol('RELEASE_POLL_MS');
export const DEFAULT_RELEASE_POLL_MS = 2_000;

/** After 5, 15, 45 and 135 seconds, then every 5 minutes: about 18 minutes in all. */
const MAX_ATTEMPTS = 8;
const RETRY_SECONDS = 'least(5 * power(3, attempts - 1), 300)';
/** Longer than a build can take without a sign of life (`stillBuilding`). After that, the instance that did it is gone. */
const LOST_AFTER = `interval '2 minutes'`;

interface Build {
  id: string;
  projectId: string;
  number: number;
  /** Also tells this build from a later one of the same release, when it was taken for lost. */
  attempts: number;
}

/**
 * Builds the releases that were asked for (`requestRelease`), one at a time for each project. Several instances can do this
 * at the same time. The pointer moves last, so until then, and after a failure, people keep the release they had.
 */
@Injectable()
export class ReleaseWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('ReleaseWorker');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopping = false;
  private failing = false;

  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
    private readonly files: ReleaseFiles,
    private readonly articles: ArticleFiles,
    @Inject(RELEASE_POLL_MS) private readonly pollMs: number,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.storage.available || this.pollMs === 0) return;
    this.timer = setInterval(() => {
      this.running ??= this.run()
        .then(() => void (this.failing = false))
        .catch((error: unknown) => {
          // Once, not every two seconds, while the database is away.
          if (!this.failing) this.logger.error(error);
          this.failing = true;
        })
        .finally(() => (this.running = undefined));
    }, this.pollMs);
    this.timer.unref();
  }

  /** Before the database closes: finishes the build it is at. */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    await this.running;
  }

  /**
   * Builds until nothing waits. Only deleting a project locks out `key share`. That can take minutes, so its releases
   * are left out as if it were gone: waiting would hold up the releases of every other project.
   */
  async run(): Promise<void> {
    await this.giveUpLost();
    for (let build = await this.next(); build; build = this.stopping ? undefined : await this.next()) await this.build(build);
  }

  private async giveUpLost(): Promise<void> {
    const lost = await this.db.query<Build>(
      `select r.id, r.project_id as "projectId", r.number, r.attempts from releases r join projects p on p.id = r.project_id
       where r.state = 'building' and r.started_at < now() - ${LOST_AFTER} for key share of p skip locked`,
    );
    for (const build of lost) await this.failed(build, 'The build stopped halfway.', true);
  }

  private async next(): Promise<Build | undefined> {
    const [build] = await this.db.query<Build>(
      `update releases set state = 'building', attempts = attempts + 1, started_at = now()
       where id = (
         select r.id from releases r join projects p on p.id = r.project_id
         where r.state = 'queued' and (r.attempts = 0 or r.started_at + make_interval(secs => ${RETRY_SECONDS}) <= now())
           and not exists (select from releases b where b.project_id = r.project_id and b.state = 'building')
         order by r.created_at limit 1 for update of r skip locked for key share of p skip locked
       ) returning id, project_id as "projectId", number, attempts`,
    );
    return build;
  }

  private async build(build: Build): Promise<void> {
    const { projectId, number, attempts } = build;
    let content: LiveContent | undefined;
    try {
      content = await this.db.transaction(async (tx) => {
        // Every query sees the same moment.
        await tx.query('set transaction isolation level repeatable read, read only');
        return loadLiveContent(tx, projectId);
      });
      const release = buildRelease(content, number, { picture: (path) => this.files.pictureUrl(path), article: (path) => this.files.url(projectId, path) });
      await this.articles.write(projectId, content, () => this.stillBuilding(build));
      const key = await this.files.upload(projectId, attempts, release);
      if (!(await this.goLive(build, key))) await this.files.remove(key);
    } catch (error) {
      this.logger.error(error, { projectId, release: number, attempt: attempts });
      // The same content would fail again.
      if (error instanceof ZodError) await this.failed(build, content ? inWords(content) : UNKNOWN, false);
      else await this.failed(build, error instanceof ApiError ? 'The file could not be saved.' : UNKNOWN, true);
    }
  }

  /** Or another instance takes the build for lost. */
  private async stillBuilding({ id, attempts }: Build): Promise<void> {
    await this.db.query(`update releases set started_at = now() where id = $1 and state = 'building' and attempts = $2`, [id, attempts]);
  }

  /** False when someone went back to an earlier release in the meantime, the build was taken for lost, or the project is gone. */
  private goLive({ id, projectId, number, attempts }: Build, key: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [project] = await tx.query('select id from projects where id = $1 for no key update', [projectId]);
      const [wanted] = await tx.query(`select id from releases where id = $1 and state = 'building' and attempts = $2`, [id, attempts]);
      if (!project || !wanted) return false;
      await tx.query(`update releases set state = 'ready', storage_key = $2, error = null, finished_at = now() where id = $1`, [id, key]);
      await tx.query('update projects set live_release_id = $2 where id = $1', [projectId, id]);
      // Last, so that nothing can still go wrong here after people get it.
      await this.files.pointTo(projectId, number, key);
      return true;
    });
  }

  private async failed({ id, projectId, number, attempts }: Build, reason: string, retry: boolean): Promise<void> {
    const state = await this.db.transaction(async (tx) => {
      await lockProject(tx, projectId);
      const [release] = await tx.query<{ state: string }>(
        `update releases r set error = $3, finished_at = case when $4 then null else now() end, state = (case
           when exists (select from releases n where n.project_id = r.project_id and n.number > r.number and n.state = 'queued') then 'skipped'
           when $4 then 'queued' else 'failed' end)::release_state
         where id = $1 and state = 'building' and attempts = $2 returning state`,
        [id, attempts, reason, retry && attempts < MAX_ATTEMPTS],
      );
      return release?.state;
    }).catch((error: unknown) => {
      // The project was deleted. Its releases went with it.
      if (error instanceof ApiError && error.code === 'not_found') return undefined;
      throw error;
    });
    if (state === 'failed') this.logger.error('A release failed. People keep the previous one', { projectId, release: number, reason });
  }
}

const UNKNOWN = 'The release could not be built.';

function inWords(content: LiveContent): string {
  const [item] = contentProblems(content, []);
  return item ? `"${item.name}" cannot be shown: ${item.problems[0]!.message}` : UNKNOWN;
}
