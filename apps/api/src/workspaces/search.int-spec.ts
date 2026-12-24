import type { NestExpressApplication } from '@nestjs/platform-express';
import type { SearchResults } from '@fnara/contracts';
import { Client } from 'pg';
import { loadEnv } from '../env.js';
import { onlyLocal, signUp } from '../testing/local-stack.js';
import { startApp, withToken } from '../testing/test-app.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
const env = loadEnv();
onlyLocal(env);
const run = crypto.randomUUID();
const admin = new Client({ connectionString: process.env.DATABASE_URL });
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let me: Awaited<ReturnType<typeof signUp>>;
let project: string;

async function newProject(): Promise<string> {
  const { rows } = await admin.query<{ id: string }>('insert into projects (name) values ($1) returning id', [run]);
  return rows[0]!.id;
}
async function item(kind: 'guide' | 'article', name: string, { draft = {}, stage = 'draft', to = project } = {}): Promise<string> {
  const { rows } = await admin.query<{ id: string }>(
    'insert into content_items (project_id, kind, name, stage, draft) values ($1, $2, $3, $4, $5) returning id',
    [to, kind, name, stage, draft],
  );
  const { id } = rows[0]!;
  if (kind === 'guide') await admin.query(`insert into flows (id, project_id, type) values ($1, $2, 'survey')`, [id, to]);
  else await admin.query('insert into articles (id, project_id) values ($1, $2)', [id, to]);
  return id;
}
async function person(externalId: string, traits: object, to = project): Promise<string> {
  const { rows } = await admin.query<{ id: string }>('insert into end_users (project_id, external_id, traits) values ($1, $2, $3) returning id', [to, externalId, traits]);
  return rows[0]!.id;
}
async function search(text: string): Promise<SearchResults> {
  const response = await call(`/v1/projects/${project}/search?text=${encodeURIComponent(text)}`, withToken(me.token));
  expect(response.status).toBe(200);
  return (await response.json()) as SearchResults;
}

beforeAll(async () => {
  await admin.connect();
  me = await signUp(env, `search-${run}@example.com`);
  ({ app, call } = await startApp(env));
  project = await newProject();
  await admin.query(`insert into memberships values ($1, $2, 'editor')`, [project, me.id]);
});
afterAll(async () => {
  await app?.close();
  await admin.query('delete from projects where name = $1', [run]);
  await admin.query('delete from auth.users where email = $1', [`search-${run}@example.com`]);
  await admin.end();
});

describe('search', () => {
  it('finds guides, articles and people by a part of their name, in any case', async () => {
    const guide = await item('guide', 'Welcome to Harbour');
    const article = await item('article', 'untitled', { draft: { title: 'How the HARBOUR works' } });
    const named = await person('u-1', { name: 'Hanna Harbour', email: 'hanna@example.com' });
    const byEmail = await person('u-2', { email: 'team@harbour.example' });
    const byId = await person('harbour-3', {});
    await item('guide', 'Something else');

    const found = await search(' harbour ');
    expect(found.guides).toEqual([{ id: guide, name: 'Welcome to Harbour', type: 'survey' }]);
    expect(found.articles).toEqual([{ id: article, title: 'How the HARBOUR works' }]);
    expect(found.people).toHaveLength(3);
    expect(found.people).toEqual(
      expect.arrayContaining([
        { id: named, name: 'Hanna Harbour', email: 'hanna@example.com' },
        { id: byEmail, name: 'team@harbour.example', email: 'team@harbour.example' },
        { id: byId, name: 'harbour-3', email: null },
      ]),
    );
  });

  it('leaves out the archive and other workspaces, and takes % and _ as they are', async () => {
    const other = await newProject();
    await item('guide', 'Secret plan', { to: other });
    await item('article', 'Secret plan', { to: other });
    await person('secret-plan', {}, other);
    await item('guide', 'Secret, archived', { stage: 'archived' });
    const nothing = { guides: [], articles: [], people: [] };
    expect(await search('secret')).toEqual(nothing);
    expect(await search('%')).toEqual(nothing);
    expect(await search('_')).toEqual(nothing);
  });

  it('gives a few of each kind, and needs a text', async () => {
    await Promise.all(Array.from({ length: 9 }, (_, i) => item('guide', `Many ${i}`)));
    expect((await search('many')).guides).toHaveLength(6);
    expect((await call(`/v1/projects/${project}/search?text=%20`, withToken(me.token))).status).toBe(400);
  });
});
