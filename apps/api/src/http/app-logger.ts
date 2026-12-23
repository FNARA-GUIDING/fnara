import { ConsoleLogger } from '@nestjs/common';
import { DatabaseError } from 'pg';
import { requestContext } from './request-context.js';

/** Adds the request id to every line, and keeps values out of database errors. */
export class AppLogger extends ConsoleLogger {
  constructor(options: { json: boolean }) {
    super({ ...options, flattenParams: true });
  }

  protected override printMessages(...args: Parameters<ConsoleLogger['printMessages']>): void {
    const [messages, context, level, stream, stack, params] = args;
    const request = requestContext.getStore();
    super.printMessages(messages.map(withoutValues), context, level, stream, stack, request ? { ...params, ...request } : params);
  }
}

/** Postgres quotes the row or the value that it refused, and that can be someone's trait or email. */
function withoutValues(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  if (!(error instanceof DatabaseError)) {
    if (error.cause) error.cause = withoutValues(error.cause);
    return error;
  }
  const { code, table, column, constraint } = error;
  // Class 22: "invalid input syntax for type uuid: "..."".
  const safe = new Error(code?.startsWith('22') ? 'The database refused a value' : error.message);
  safe.name = 'DatabaseError';
  safe.stack = [`${safe.name}: ${safe.message}`, ...(error.stack?.split('\n').filter((line) => /^\s+at /.test(line)) ?? [])].join('\n');
  return Object.assign(safe, { code, table, column, constraint });
}
