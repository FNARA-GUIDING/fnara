import { type Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { AppModule, configureApp } from '../app.module.js';
import { Database, type Queryable } from '../database.js';
import { EMAIL_LIMITS, type EmailLimitValues } from '../email/email-limits.js';
import type { Env } from '../env.js';
import { AppLogger } from '../http/app-logger.js';
import { type WebsiteCheck, WEBSITE_CHECK } from '../http/cors.js';
import { RELEASE_POLL_MS } from '../releases/release-worker.js';
import { SUMMARIZE_EVERY_MS } from '../results/summarizer.js';
import { type Limits, LIMITS } from '../sdk/rate-limits.js';
import { STUDIO_LIMITS, type StudioLimitValues } from '../studio/studio-limits.js';

interface Options {
  controllers?: Type[];
  /** Instead of Postgres. */
  database?: Queryable;
  mayCallSdk?: WebsiteCheck;
  limits?: Limits;
  emailLimits?: EmailLimitValues;
  studioLimits?: StudioLimitValues;
  /** Builds releases by itself. Otherwise a test calls `ReleaseWorker.run`. */
  releasePollMs?: number;
}

/** The real application on a free port, with extra controllers. */
export async function startApp(
  env: Env,
  { controllers = [], database, mayCallSdk, limits, emailLimits, studioLimits, releasePollMs = 0 }: Options = {},
) {
  const builder = Test.createTestingModule({ imports: [AppModule.with(env)], controllers })
    .overrideProvider(RELEASE_POLL_MS).useValue(releasePollMs)
    // A test calls `Summarizer.run`.
    .overrideProvider(SUMMARIZE_EVERY_MS).useValue(0);
  if (database) builder.overrideProvider(Database).useValue(database);
  if (mayCallSdk) builder.overrideProvider(WEBSITE_CHECK).useValue(mayCallSdk);
  if (limits) builder.overrideProvider(LIMITS).useValue(limits);
  if (emailLimits) builder.overrideProvider(EMAIL_LIMITS).useValue(emailLimits);
  if (studioLimits) builder.overrideProvider(STUDIO_LIMITS).useValue(studioLimits);
  const app = (await builder.compile()).createNestApplication<NestExpressApplication>({ logger: new AppLogger({ json: true }) });
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return { app, call: (path: string, init?: RequestInit) => fetch(url + path, init) };
}

export const withToken = (token: string): RequestInit => ({ headers: { authorization: `Bearer ${token}` } });

/** Collects what the application prints. */
export function captureLogs() {
  const lines: string[] = [];
  const write = (chunk: unknown) => lines.push(String(chunk)) > 0;
  const spies = [vi.spyOn(process.stdout, 'write').mockImplementation(write), vi.spyOn(process.stderr, 'write').mockImplementation(write)];
  return {
    text: () => lines.join(''),
    records: () => lines.filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Record<string, unknown>),
    stop: () => spies.forEach((spy) => spy.mockRestore()),
  };
}
