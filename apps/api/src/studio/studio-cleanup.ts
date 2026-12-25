import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Database } from '../database.js';

const HOUR = 3_600_000;

/** Removes links and sessions that are over. Several instances can do this at the same time. */
@Injectable()
export class StudioCleanup implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('StudioCleanup');
  private timer?: NodeJS.Timeout;

  constructor(private readonly db: Database) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.run().catch((error: unknown) => this.logger.error(error)), HOUR);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** A link that was not used in time, and a session that ended or ran out. */
  async run(): Promise<void> {
    await this.db.query(
      `delete from builder_sessions where id in (
         select id from builder_sessions where ended_at is not null or coalesce(session_expires_at, expires_at) <= now() for update skip locked)`,
    );
  }
}
