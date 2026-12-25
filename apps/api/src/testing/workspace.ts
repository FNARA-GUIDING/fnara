import type { PublishResult, Release, ReleasePointer, Releases } from '@fnara/contracts';
import { releaseSchema } from '@fnara/contracts/schemas';
import { Client } from 'pg';
import { AssetsCleanup } from '../assets/assets-cleanup.js';
import type { Env } from '../env.js';
import { ReleaseWorker } from '../releases/release-worker.js';
import { onlyLocal, signUp } from './local-stack.js';
import { startApp } from './test-app.js';

/** The application on the local stack, with Kim, who edits a new project before each test. `stop` deletes everything made here. */
export async function startWorkspace(env: Env, options?: Parameters<typeof startApp>[1]) {
  onlyLocal(env);
  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  const run = crypto.randomUUID();
  const kim = await signUp(env, `kim-${run}@example.com`);
  await admin.query(`update accounts set name = 'Kim' where id = $1`, [kim.id]);
  const { app, call } = await startApp(env, options);

  let project = '';

  /** With English as the main language and French next to it. */
  async function newProject(): Promise<string> {
    const { rows } = await admin.query<{ id: string }>('insert into projects (name) values ($1) returning id', [run]);
    project = rows[0]!.id;
    await admin.query(`insert into memberships values ($1, $2, 'editor')`, [project, kim.id]);
    await admin.query(`insert into project_languages (project_id, code, is_main) values ($1, 'en', true), ($1, 'fr', false)`, [project]);
    await admin.query(`insert into project_keys (project_id, kind, value) values ($1, 'public', $2)`, [project, `pk_${project}`]);
    await admin.query(`insert into allowed_origins values ($1, 'https://app.example.com')`, [project]);
    return project;
  }
  async function send<T>(method: string, path: string, body?: unknown) {
    const headers = { authorization: `Bearer ${kim.token}`, 'content-type': 'application/json' };
    return answer<T>(await call(`/v1/projects/${project}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  }
  /** The answer, when the call worked. */
  async function ok<T>(method: string, path: string, body?: unknown): Promise<T> {
    const { status, body: answer } = await send<T>(method, path, body);
    if (status >= 300) throw new Error(`${status} ${JSON.stringify(answer)}`);
    return answer;
  }
  /** As the SDK on the customer's site. */
  async function sdk(path: string, body: object) {
    const headers = { origin: 'https://app.example.com', 'content-type': 'application/json' };
    return answer<unknown>(await call(`/sdk/${path}`, { method: 'POST', headers, body: JSON.stringify({ projectKey: `pk_${project}`, ...body }) }));
  }
  async function translate(id: string, texts: Record<string, string>): Promise<void> {
    await admin.query(`insert into content_translations (project_id, item_id, language, texts) values ($1, $2, 'fr', $3)`, [
      project,
      id,
      JSON.stringify(Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, { text, source: '' }]))),
    ]);
  }
  async function publish(...ids: string[]): Promise<void> {
    expect((await ok<PublishResult>('POST', '/publish', { itemIds: ids })).items).toEqual([]);
  }
  /** How many releases were asked for. */
  const releases = async () => (await admin.query('select from releases where project_id = $1', [project])).rowCount!;
  /** Builds what waits, and reads what a website gets then. */
  async function live(): Promise<Release> {
    await app.get(ReleaseWorker).run();
    const { pointerUrl } = await ok<Releases>('GET', '/releases');
    const { url } = await read<ReleasePointer>(pointerUrl);
    return releaseSchema.parse(await read(url));
  }
  async function stop(): Promise<void> {
    await admin.query('delete from projects where name = $1', [run]);
    await app.get(AssetsCleanup).run();
    await app.close();
    await admin.query('delete from auth.users where id = $1', [kim.id]);
    await admin.end();
  }

  return { app, admin, call, newProject, send, ok, sdk, translate, publish, releases, live, stop, project: () => project };
}

async function answer<T>(response: Response) {
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : undefined) as T };
}

export async function read<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return (await response.json()) as T;
}
