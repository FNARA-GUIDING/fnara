import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Database } from '../database.js';
import { Storage } from '../storage.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';

/** `published` and `last_used_at` are kept by triggers (20261223120000_pictures.sql). */
const UNUSED = `not published and (last_used_at < now() - interval '7 days' or (checked_at is null and created_at < now() - interval '1 day'))`;

/** Removes files that nothing uses any more. Several instances can do this at the same time. */
@Injectable()
export class AssetsCleanup implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('AssetsCleanup');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: Database,
    private readonly storage: Storage,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.storage.available) return;
    this.timer = setInterval(() => {
      // While storage does not answer, one run can take longer than an hour.
      if (this.running) return;
      this.running = true;
      // `run` has logged what went wrong.
      void this.run().catch(() => undefined).finally(() => (this.running = false));
    }, HOUR);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** One project that fails does not stop the others. Logs every error, and throws the first one at the end. */
  async run(): Promise<void> {
    const errors: unknown[] = [];
    const attempt = async (work: () => Promise<void>, details = {}) => {
      try {
        await work();
      } catch (error) {
        this.logger.error(error, details);
        errors.push(error);
      }
    };

    // Never checked, or left behind after the check. An upload address works for two hours.
    await attempt(() => this.storage.removeOlderThan('uploads', new Date(Date.now() - DAY)));
    await attempt(async () => {
      const deleted = await this.db.query<{ id: string }>('select id from deleted_projects d where not exists (select from projects p where p.id = d.id)');
      for (const { id } of deleted) await attempt(() => this.removeDeleted(id), { projectId: id });
    });
    await attempt(async () => {
      const projects = await this.db.query<{ id: string }>(`select distinct project_id as id from assets where ${UNUSED}`);
      for (const { id } of projects) await attempt(() => this.removeUnused(id), { projectId: id });
    });
    if (errors.length > 0) throw errors[0];
  }

  private async removeDeleted(projectId: string): Promise<void> {
    for (const bucket of ['uploads', 'assets', 'releases'] as const) await this.storage.removeFolder(bucket, projectId);
    await this.db.query('delete from deleted_projects where id = $1', [projectId]);
  }

  private async removeUnused(projectId: string): Promise<void> {
    // A draft that nobody saved for a week still uses its pictures.
    await this.db.query(
      `update assets set last_used_at = now()
       where project_id = $1 and checked_at is not null and ${UNUSED} and id in (
         select cover_asset_id from product_updates where project_id = $1 and cover_asset_id is not null
         union all
         select m[1]::uuid from content_items, regexp_matches(draft::text, '${UUID}', 'g') m where project_id = $1
       )`,
      [projectId],
    );
    let removed: number;
    do {
      // The files go before the commit: when storage fails, the rows stay for the next time.
      // A save that takes a picture back changes its row, so this waits for that save and then leaves the picture alone.
      removed = await this.db.transaction(async (tx) => {
        const assets = await tx.query<{ id: string }>(
          `delete from assets where id in (select id from assets where project_id = $1 and ${UNUSED} order by id limit 20 for update) returning id`,
          [projectId],
        );
        for (const { id } of assets) await this.storage.removeFolder('assets', `${projectId}/${id}`);
        return assets.length;
      });
    } while (removed > 0);
  }
}
