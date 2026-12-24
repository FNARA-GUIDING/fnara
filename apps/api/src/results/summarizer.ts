import { type BeforeApplicationShutdown, Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Database } from '../database.js';
import { addToSummaries } from './summaries.js';

/** How often to look for events to sum. 0: never by itself. */
export const SUMMARIZE_EVERY_MS = Symbol('SUMMARIZE_EVERY_MS');
export const DEFAULT_SUMMARIZE_EVERY_MS = 10 * 60_000;

/** Events at a time, so that people who sign in and late events never wait long for the lock. */
const EVENTS_PER_STEP = 20_000;
/** Whole hours, so that a person who is busy all day is written once an hour at most. */
const UNTIL = `date_trunc('hour', now())`;

/** Fills the summaries (see the migration `results`). Several instances can do this at the same time. */
@Injectable()
export class Summarizer implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Summarizer');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly db: Database,
    @Inject(SUMMARIZE_EVERY_MS) private readonly everyMs: number,
  ) {}

  onApplicationBootstrap(): void {
    if (this.everyMs === 0) return;
    this.timer = setInterval(() => {
      this.running ??= this.run()
        .catch((error: unknown) => this.logger.error(error))
        .finally(() => (this.running = undefined));
    }, this.everyMs);
    this.timer.unref();
  }

  /** Before the database closes: finishes the step it is at. */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    await this.running;
  }

  /** Sums everything up to the last full hour. One project that fails does not stop the others: the next run tries again. */
  async run(eventsPerStep = EVENTS_PER_STEP): Promise<void> {
    const projects = await this.db.query<{ id: string }>(
      `select s.project_id as id from summaries s
       where exists (select from events e where e.project_id = s.project_id and e.occurred_at >= s.summed_until and e.occurred_at < ${UNTIL})`,
    );
    for (const { id } of projects) {
      try {
        while (!this.stopping && (await this.step(id, eventsPerStep)));
      } catch (error) {
        this.logger.error(error, { projectId: id });
      }
    }
  }

  /** False when there is nothing left. */
  private step(projectId: string, eventsPerStep: number): Promise<boolean> {
    return this.db.transaction(
      async (tx) => {
        // Leaves a project alone that is being deleted, like `savePeople`. Times stay text: a `Date` has no microseconds.
        const [project] = await tx.query('select from projects where id = $1 for key share skip locked', [projectId]);
        if (!project) return false;
        const [from] = await tx.query<{ at: string }>('select summed_until::text as at from summaries where project_id = $1 for update', [projectId]);
        const [to] = await tx.query<{ at: string; is_last: boolean }>(
          `select coalesce(t.at, ${UNTIL})::text as at, t.at is null as is_last from (select (
             select e.occurred_at + interval '1 microsecond' from events e where e.project_id = $1 and e.occurred_at >= $2 and e.occurred_at < ${UNTIL}
             order by e.occurred_at offset $3 limit 1) as at) t`,
          [projectId, from!.at, eventsPerStep - 1],
        );
        const source = 'events e where e.project_id = $1 and e.occurred_at >= $2 and e.occurred_at < $3';
        const values = [projectId, from!.at, to!.at];
        // Who deletes a person or a guide locks it first and its rows here after that. So the same order here.
        for (const [table, column] of [['end_users', 'end_user_id'], ['flows', 'flow_id']]) {
          await tx.query(`select from ${table} where id in (select e.${column} from ${source}) order by id for key share`, values);
        }
        await addToSummaries(tx, source, values);
        // Another instance may have come further in the meantime.
        await tx.query('update summaries set summed_until = greatest(summed_until, $2) where project_id = $1', [projectId, to!.at]);
        return !to!.is_last;
      },
      { seconds: 60 },
    );
  }
}
