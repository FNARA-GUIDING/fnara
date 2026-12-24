import { type BeforeApplicationShutdown, Injectable, Logger } from '@nestjs/common';
import { Database } from '../database.js';

const WRITE_EVERY_MS = 1_000;
/** For each project. The origin can be made up, so the list must not grow forever. */
const MAX_WEBSITES = 100;

/** Counts the websites that were refused. Written down in groups: a busy website that someone forgot to add must not keep the database busy. */
@Injectable()
export class TurnedAway implements BeforeApplicationShutdown {
  private readonly logger = new Logger('TurnedAway');
  private readonly counts = new Map<string, Map<string, number>>();
  private timer?: NodeJS.Timeout;
  private writing = Promise.resolve();

  constructor(private readonly db: Database) {}

  add(projectId: string, origin: string, count = 1): void {
    const origins = this.counts.get(projectId) ?? new Map<string, number>();
    if (!origins.has(origin) && origins.size >= MAX_WEBSITES) return;
    this.counts.set(projectId, origins.set(origin, (origins.get(origin) ?? 0) + count));
    this.timer ??= setTimeout(() => void this.write(), WRITE_EVERY_MS).unref();
  }

  /** Writes what was counted so far. Never fails: what could not be written waits for the next time. */
  write(): Promise<void> {
    return (this.writing = this.writing.then(async () => {
      clearTimeout(this.timer);
      this.timer = undefined;
      const rows = [...this.counts].flatMap(([projectId, origins]) => [...origins].map(([origin, count]) => ({ projectId, origin, count })));
      this.counts.clear();
      if (!rows.length) return;
      try {
        await this.save(rows);
      } catch (error) {
        this.logger.error(error);
        for (const { projectId, origin, count } of rows) this.add(projectId, origin, count);
      }
    }));
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.write();
    clearTimeout(this.timer);
  }

  private async save(rows: { projectId: string; origin: string; count: number }[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Joined with projects, because one may be deleted by now. One that is being deleted is left out too: waiting would hold up the others.
      // In a fixed order, so that two instances do not wait for each other.
      const written = await tx.query<{ project_id: string }>(
        `insert into turned_away_origins as t (project_id, origin, count)
         select p.id, r.origin, r.count from unnest($1::uuid[], $2::text[], $3::bigint[]) as r (project_id, origin, count)
         join projects p on p.id = r.project_id
         order by p.id, r.origin for key share of p skip locked
         on conflict (project_id, origin) do update set count = t.count + excluded.count, last_seen_at = now()
         returning t.project_id`,
        [rows.map((r) => r.projectId), rows.map((r) => r.origin), rows.map((r) => r.count)],
      );
      // Ignored websites stay, or they would show up again.
      await tx.query(
        `delete from turned_away_origins t using (
           select project_id, origin, row_number() over (partition by project_id order by last_seen_at desc, count desc, origin) as place
           from turned_away_origins where project_id = any($1::uuid[]) and ignored_at is null
         ) ranked
         where t.project_id = ranked.project_id and t.origin = ranked.origin and ranked.place > ${MAX_WEBSITES}`,
        [[...new Set(written.map((r) => r.project_id))]],
      );
    });
  }
}
