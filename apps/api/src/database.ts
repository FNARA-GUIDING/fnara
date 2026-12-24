import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { DatabaseError, Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { ENV, type Env } from './env.js';
import { ApiError } from './http/api-error.js';

export interface Queryable {
  /** Values go in `values`, as `$1`, `$2`. Never put one in `text`. */
  query<Row extends QueryResultRow>(text: string, values?: unknown[]): Promise<Row[]>;
}

/** Tries of `transactionWithRetry`. A lock may take 5 seconds and a statement 15, so the last try outlives the slowest delete. */
const TRIES = 3;
/** Deadlock, and a lock that took too long. The transaction was rolled back, and the next time it can work. */
const LOCK_FAILURES = ['40P01', '55P03'];

export interface TransactionOptions {
  /** How long one statement may take, instead of 15 seconds. */
  seconds?: number;
}

@Injectable()
export class Database implements Queryable, OnApplicationShutdown {
  private readonly logger = new Logger('Database');
  private readonly pool: Pool;
  /** Connections that broke while in use. */
  private readonly lost = new WeakSet<PoolClient>();

  /** Connects on first use, so the API starts without a database. */
  constructor(@Inject(ENV) env: Env) {
    this.pool = new Pool({
      connectionString: env.API_DATABASE_URL,
      application_name: 'fnara-api',
      connectionTimeoutMillis: 5_000,
      // For a server that stopped answering. The role has a shorter limit for slow statements.
      query_timeout: 20_000,
    });
    // Without a listener, a connection that breaks ends the process, also while a transaction holds it.
    this.pool.on('connect', (client) =>
      client.on('error', (error) => {
        this.lost.add(client);
        this.logger.warn('Connection lost', { reason: error.message });
      }),
    );
    this.pool.on('error', () => undefined);
  }

  async query<Row extends QueryResultRow>(text: string, values?: unknown[]): Promise<Row[]> {
    return this.withClient(async (client) => (await this.run<Row>(client, text, values)).rows);
  }

  /** Commits when `work` resolves, rolls back when it throws. Use only `tx` inside. */
  async transaction<T>(work: (tx: Queryable) => Promise<T>, { seconds }: TransactionOptions = {}): Promise<T> {
    return this.withClient(async (client) => {
      await this.run(client, 'begin');
      if (seconds) await this.run(client, `set local statement_timeout = '${seconds}s'`);
      const result = await work({ query: async <Row extends QueryResultRow>(text: string, values?: unknown[]) => (await this.run<Row>(client, text, values, seconds)).rows });
      // Postgres answers "rollback" to a commit after a failed statement whose error was swallowed.
      const { command } = await this.run(client, 'commit');
      if (command !== 'COMMIT') throw new Error('The transaction was rolled back: a statement in it had failed');
      return result;
    });
  }

  /** Like `transaction`, but runs `work` again when a lock stopped it, so `work` may do nothing outside `tx`. After the last try: 503. */
  async transactionWithRetry<T>(work: (tx: Queryable) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.transaction(work);
      } catch (error) {
        if (!(error instanceof DatabaseError) || !LOCK_FAILURES.includes(error.code ?? '')) throw error;
        if (attempt === TRIES) throw new ApiError('unavailable', undefined, { cause: error });
        this.logger.warn('A lock stopped a transaction, which runs again', { code: error.code, attempt });
      }
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }

  /** A connection that broke or stopped answering is our problem: 503, and nobody uses it again. */
  private async run<Row extends QueryResultRow>(client: PoolClient, text: string, values?: unknown[], seconds?: number): Promise<QueryResult<Row>> {
    // Postgres gets 5 seconds more to answer than the statement may take, like in the pool. The types of pg do not know this option.
    const statement = { text, values, ...(seconds && { query_timeout: (seconds + 5) * 1000 }) };
    try {
      return await client.query<Row>(statement);
    } catch (cause) {
      const ended = cause instanceof DatabaseError && (cause.severity === 'FATAL' || cause.severity === 'PANIC');
      // `query_timeout` has no code of its own.
      const silent = cause instanceof Error && cause.message === 'Query read timeout';
      if (ended || silent) this.lost.add(client);
      if (this.lost.has(client)) throw new ApiError('unavailable', undefined, { cause });
      throw cause;
    }
  }

  private async withClient<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect().catch((cause: unknown) => {
      throw new ApiError('unavailable', undefined, { cause });
    });
    try {
      const result = await work(client);
      client.release();
      return result;
    } catch (error) {
      // Harmless outside a transaction. When this fails too, or cannot be asked, closing the connection rolls back.
      const broken = this.lost.has(client) || (await this.run(client, 'rollback').then(() => false, () => true));
      client.release(broken);
      throw error;
    }
  }
}
