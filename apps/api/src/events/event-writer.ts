import { type BeforeApplicationShutdown, Injectable, Logger } from '@nestjs/common';
import { setTimeout as wait } from 'node:timers/promises';
import { DatabaseError } from 'pg';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { type ReceivedEvent, saveEvents } from './save-events.js';

const WRITE_EVERY_MS = 200;
const RETRY_AFTER_MS = 1_000;
const MAX_PER_WRITE = 1_000;
/** Over a minute and a half of 500 events a second. After that the SDK gets an error, keeps its events and sends them later. */
export const MAX_WAITING = 50_000;
/** How long `identify` waits for the events before it. */
const SOON_MS = 1_000;
/** Shorter than the 10 seconds Docker gives a container to stop. */
const SHUTDOWN_MS = 8_000;

/**
 * Holds accepted events for a moment and writes them in groups. While the database is away they wait here.
 * An event is lost only when the process dies without a normal stop, or stops while the database is away.
 */
@Injectable()
export class EventWriter implements BeforeApplicationShutdown {
  private readonly logger = new Logger('EventWriter');
  private waiting: ReceivedEvent[] = [];
  private timer?: NodeJS.Timeout;
  private writing: Promise<void> = Promise.resolve();
  private next?: Promise<void>;
  private closed = false;

  constructor(private readonly db: Database) {}

  /** Takes all of them or throws. */
  add(events: ReceivedEvent[]): void {
    if (this.closed || this.waiting.length + events.length > MAX_WAITING) throw new ApiError('unavailable');
    this.waiting.push(...events);
    if (events.length) this.schedule(WRITE_EVERY_MS);
  }

  /** Writes what waits now. Never fails: what could not be written is tried again. Calls that come during a write share the one after it. */
  flush(): Promise<void> {
    return (this.next ??= this.writing.then(() => {
      this.next = undefined;
      return (this.writing = this.write());
    }));
  }

  /** For someone who waits for the answer. */
  async flushSoon(): Promise<void> {
    if (this.waiting.length) await Promise.race([this.flush(), wait(SOON_MS, undefined, { ref: false })]);
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    const deadline = wait(SHUTDOWN_MS, 'late' as const, { ref: false });
    while ((await Promise.race([this.flush(), deadline])) !== 'late' && this.waiting.length) await wait(RETRY_AFTER_MS);
    clearTimeout(this.timer);
    if (this.waiting.length) this.logger.error('Events lost: the database did not take them before the stop', { count: this.waiting.length });
  }

  private schedule(ms: number): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, ms).unref();
  }

  private async write(): Promise<void> {
    // Only what is here now, or a busy moment would keep `flush` going.
    let left = this.waiting.length;
    try {
      while (left > 0) {
        const group = this.waiting.slice(0, Math.min(left, MAX_PER_WRITE));
        await this.save(group);
        this.waiting.splice(0, group.length);
        left -= group.length;
      }
    } catch (error) {
      this.logger.error(error);
      // Written twice does no harm, because an event counts once.
      this.schedule(RETRY_AFTER_MS);
    }
  }

  /** The checks before this should leave nothing that the database refuses. If one event slips through, only that one is lost. */
  private async save(events: ReceivedEvent[]): Promise<void> {
    try {
      await this.db.transaction((tx) => saveEvents(tx, events));
    } catch (error) {
      if (!isRefusal(error)) throw error;
      if (events.length === 1) {
        this.logger.error(error);
        this.logger.error('Event dropped: the database refuses it', { projectId: events[0]!.projectId, type: events[0]!.event.type });
        return;
      }
      const half = Math.ceil(events.length / 2);
      await this.save(events.slice(0, half));
      await this.save(events.slice(half));
    }
  }
}

/** Values, references or sizes (classes 21, 22, 23 and 54) that will not get better. Anything else may work the next time. */
const isRefusal = (error: unknown) => error instanceof DatabaseError && /^(2[123]|54)/.test(error.code ?? '');
