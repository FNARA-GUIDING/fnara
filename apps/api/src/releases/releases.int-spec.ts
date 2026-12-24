import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ApiErrorBody, Block, Guide, GuideVersion, PublishResult, Release, ReleaseInfo, ReleasePointer, Releases, ReleaseSettings, WaitingChanges } from '@fnara/contracts';
import { releasePointerSchema, releaseSchema } from '@fnara/contracts/schemas';
import { Client } from 'pg';
import { AssetsCleanup } from '../assets/assets-cleanup.js';
import { loadEnv } from '../env.js';
import { Storage } from '../storage.js';
import { onlyLocal, signUp as signUpWith } from '../testing/local-stack.js';
import { startApp } from '../testing/test-app.js';
import { ReleaseWorker } from './release-worker.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
const env = loadEnv();
onlyLocal(env);
const admin = new Client({ connectionString: process.env.DATABASE_URL });
const run = crypto.randomUUID();
const signUp = (name: string) => signUpWith(env, `${name}-${run}@example.com`);
type Person = Awaited<ReturnType<typeof signUp>>;
type Tour = Extract<Guide, { type: 'tour' }>;
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let storage: Storage;
let worker: ReleaseWorker;
let sam: Person;
let kim: Person;
/** A new one for each test. Kim is an editor, and may publish. */
let project: string;

beforeAll(async () => {
  await admin.connect();
  [sam, kim] = await Promise.all([signUp('sam'), signUp('kim')]);
  await admin.query(`update accounts set name = case id when $1 then 'Sam Owner' else 'Kim Editor' end where id in ($1, $2)`, [sam.id, kim.id]);
  ({ app, call } = await startApp(env));
  [storage, worker] = [app.get(Storage), app.get(ReleaseWorker)];
});
beforeEach(async () => (project = await newProject()));
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await admin.query('delete from projects where name = $1', [run]);
  await app?.get(AssetsCleanup).run();
  await app?.close();
  await admin.query('delete from auth.users where email like $1', [`%${run}@example.com`]);
  await admin.end();
});

async function newProject(): Promise<string> {
  const { rows } = await admin.query<{ id: string }>('insert into projects (name) values ($1) returning id', [run]);
  const { id } = rows[0]!;
  await admin.query(`insert into memberships values ($1, $2, 'owner'), ($1, $3, 'editor')`, [id, sam.id, kim.id]);
  await admin.query(`insert into project_languages (project_id, code, is_main) values ($1, 'en', true)`, [id]);
  return id;
}

async function send<T>(method: string, path: string, body?: unknown, { as = kim, to = call } = {}) {
  const response = await to(`/v1/projects/${project}${path}`, {
    method,
    headers: { authorization: `Bearer ${as.token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : undefined) as T };
}
async function ok<T>(...args: Parameters<typeof send>): Promise<T> {
  const { status, body } = await send<T>(...args);
  if (status >= 300) throw new Error(`${status} ${JSON.stringify(body)}`);
  return body;
}

const create = <T extends Guide['type']>(type: T, name = 'Guide') => ok<Extract<Guide, { type: T }>>('POST', '/guides', { type, name });
const save = <G extends Guide>(guide: G) => ok<G>('PUT', `/guides/${guide.id}/draft`, { revision: guide.revision, draft: guide.draft });
const saveTitle = (guide: Tour, title: string) => {
  guide.draft.content.steps[0]!.blocks[0] = { type: 'heading', id: 'title', text: title };
  return save(guide);
};
const act = (guide: Guide, action: string) => ok<Guide>('POST', `/guides/${guide.id}/${action}`);
const publish = async (...guides: Guide[]) => {
  const result = await ok<PublishResult>('POST', '/publish', { itemIds: guides.map(({ id }) => id) });
  expect(result.items).toEqual([]);
  return result.release!;
};
const list = async () => (await ok<Releases>('GET', '/releases')).releases;

/** What a website gets now. Undefined before the first release. */
async function pointer(): Promise<ReleasePointer | undefined> {
  const { pointerUrl } = await ok<Releases>('GET', '/releases');
  const response = await fetch(pointerUrl);
  return response.ok ? releasePointerSchema.parse(await response.json()) : undefined;
}
async function live(): Promise<Release> {
  const response = await fetch((await pointer())!.url);
  return releaseSchema.parse(await response.json());
}
const titles = async () => (await live()).flows.map((flow) => (flow.type === 'tour' ? (flow.content.steps[0]!.blocks[0] as { text: string }).text : flow.type)).sort();

/** Storage refuses files of this project whose path matches. */
function breakStorage(matches: RegExp) {
  const write = storage.write.bind(storage);
  return vi.spyOn(storage, 'write').mockImplementation((...args) =>
    args[1].startsWith(project) && matches.test(args[1]) ? Promise.reject(new Error('Storage is broken')) : write(...args),
  );
}
const RELEASE_FILE = /\/\d+-\d+\.json$/;
const POINTER_FILE = /pointer\.json$/;
/** Lets the time before the next attempt pass. */
const later = () => admin.query(`update releases set started_at = started_at - interval '1 hour' where project_id = $1`, [project]);

describe('publishing', () => {
  it('reaches a website by itself, and so does a pause, well within a minute', async () => {
    const second = await startApp(env, { releasePollMs: 200 });
    try {
      const guide = await saveTitle(await create('tour'), 'Hello');
      const start = Date.now();
      await publish(guide);
      await expect.poll(async () => (await pointer())?.release, { timeout: 20_000 }).toBe(1);
      expect(await titles()).toEqual(['Hello']);
      await act(guide, 'pause');
      await expect.poll(async () => (await live()).flows, { timeout: 20_000 }).toEqual([]);
      // Browsers may keep the pointer for 30 seconds more.
      expect(Date.now() - start).toBeLessThan(25_000);
    } finally {
      await second.app.close();
    }
  }, 60_000);

  it('keeps the pointer for a moment, and a release for a year', async () => {
    await publish(await create('tour'));
    await worker.run();
    const { pointerUrl } = await ok<Releases>('GET', '/releases');
    expect((await fetch(pointerUrl)).headers.get('cache-control')).toMatch(/max-age=30$/);
    const file = await fetch((await pointer())!.url);
    expect(file.headers.get('cache-control')).toMatch(/max-age=31536000$/);
    expect(file.headers.get('content-type')).toContain('application/json');
  });

  it('changes nothing when one of the items has a problem, and names it', async () => {
    const good = await create('tour', 'Good');
    const bad = await create('hotspot', 'Bad');
    const result = await ok<PublishResult>('POST', '/publish', { itemIds: [good.id, bad.id] });
    expect(result).toEqual({
      release: null,
      items: [{ itemId: bad.id, name: 'Bad', problems: [{ path: 'content.hotspots.0.element', message: 'The element was not found on the page. Pick it again.' }] }],
    });
    expect(await ok('GET', `/guides/${good.id}`)).toEqual(good);
    expect(await ok('GET', `/guides/${good.id}/versions`)).toEqual([]);
    expect(await list()).toEqual([]);
    await publish(good);
  });

  it('can be checked first, which changes nothing', async () => {
    const guide = await create('tour');
    expect(await ok('POST', '/publish/check', { itemIds: [guide.id] })).toEqual({ items: [], release: null });
    expect(await ok('GET', `/guides/${guide.id}`)).toEqual(guide);
    expect(await list()).toEqual([]);
  });

  it('refuses a link to a guide that is not published, unless it is published too', async () => {
    const target = await create('survey', 'Target');
    const starter = await create('tour', 'Starter');
    starter.draft.content.steps[0]!.blocks.push(startButton(target.id));
    await save(starter);
    const { items } = await ok<PublishResult>('POST', '/publish', { itemIds: [starter.id] });
    expect(items).toMatchObject([{ name: 'Starter', problems: [{ path: 'content.steps.0.blocks.3.action.flowId', message: expect.stringContaining('"Target"') as string }] }]);
    await publish(starter, target);
  });

  it('holds one resource center, also when two people publish one at the same moment', async () => {
    const centers = await Promise.all([create('resource_center', 'One'), create('resource_center', 'Two')]);
    const results = await Promise.all(centers.map(({ id }) => ok<PublishResult>('POST', '/publish', { itemIds: [id] })));
    expect(results.filter(({ release }) => release)).toHaveLength(1);
    expect(results.flatMap(({ items }) => items)).toMatchObject([{ problems: [{ message: expect.stringContaining('Only one resource center') as string }] }]);

    // Neither can one come back next to the other.
    const [on, off] = results[0]!.release ? centers : [centers[1], centers[0]];
    await act(on, 'pause');
    await publish(off);
    expect(await send<ApiErrorBody>('POST', `/guides/${on.id}/resume`)).toMatchObject({ status: 409, body: { message: expect.stringContaining('Only one resource center') as string } });
    expect(await ok('GET', `/guides/${on.id}`)).toMatchObject({ stage: 'paused' });
  });

  it('makes a version only when something changed, with the translations of that moment', async () => {
    const guide = await create('tour');
    await admin.query(`insert into project_languages (project_id, code) values ($1, 'fr')`, [project]);
    const key = `flows.${guide.id}.content.steps.welcome.blocks.title.text`;
    const translate = (text: string) =>
      admin.query(
        `insert into content_translations (project_id, item_id, language, texts) values ($1, $2, 'fr', $3)
         on conflict (item_id, language) do update set texts = excluded.texts`,
        [project, guide.id, JSON.stringify({ [key]: { text, source: 'Welcome' }, 'flows.other.name': { text: ' ', source: 'x' } })],
      );
    await translate('Bienvenue');
    await publish(guide);
    await publish(guide);
    const versions = () => ok<GuideVersion[]>('GET', `/guides/${guide.id}/versions`);
    expect(await versions()).toMatchObject([{ number: 1, isLive: true, publishedBy: 'Kim Editor' }]);
    await translate('Salut');
    await worker.run();
    expect((await live()).languages.translations).toEqual([{ code: 'fr', direction: 'ltr', texts: { [key]: 'Bienvenue' } }]);

    await publish(guide);
    await worker.run();
    expect((await live()).languages.translations[0]!.texts).toEqual({ [key]: 'Salut' });
    expect((await live()).flows[0]!.version).toBe(2);
    expect(await versions()).toMatchObject([{ number: 2, isLive: true }, { number: 1, isLive: false }]);
  });
});

const startButton = (flowId: string): Block => ({ type: 'button', id: 'start', label: 'Go', style: 'primary', action: { type: 'start_flow', flowId } });

describe('the number of changes that wait', () => {
  it('counts live guides that were saved again, and nothing else', async () => {
    const waiting = async () => (await ok<WaitingChanges>('GET', '/changes')).count;
    const [live, paused] = [await create('tour'), await create('tour')];
    await saveTitle(await create('tour'), 'Never published');
    await publish(live, paused);
    expect(await waiting()).toBe(0);

    await saveTitle(live, 'Changed');
    await saveTitle(paused, 'Changed too');
    expect(await waiting()).toBe(2);
    await act(paused, 'pause');
    expect(await waiting()).toBe(1);
    await publish(live);
    expect(await waiting()).toBe(0);
  });
});

describe('the file', () => {
  it('holds no draft, no email or name of a member, and nothing internal', async () => {
    const folder = await ok<{ id: string }>('POST', '/folders', { name: 'Secret folder' });
    const guide = await saveTitle(await create('tour', 'Secret guide name'), 'Public title');
    await ok('PATCH', `/guides/${guide.id}`, { folderId: folder.id });
    await publish(guide);
    await saveTitle(guide, 'Secret draft');
    await saveTitle(await create('tour'), 'Secret new guide');
    await worker.run();
    const file = await (await fetch((await pointer())!.url)).text();
    expect(file).toContain('Public title');
    expect(file).not.toMatch(/secret|@example\.com|Kim Editor|Sam Owner/i);
    expect(file).not.toContain(run);
    expect(file).not.toContain(kim.id);
  });

  it('has no link to a paused guide, until it is resumed', async () => {
    const target = await saveTitle(await create('tour'), 'Target');
    const starter = await create('announcement');
    starter.draft.content.blocks.push(startButton(target.id));
    await publish(await save(starter), target);
    await act(target, 'pause');
    await worker.run();
    const [flow, ...rest] = (await live()).flows;
    expect(rest).toEqual([]);
    expect(JSON.stringify(flow)).not.toContain(target.id);
    await act(target, 'resume');
    await worker.run();
    expect(JSON.stringify((await live()).flows.find(({ id }) => id === starter.id))).toContain(target.id);
  });

  it.each(['unpublish', 'archive', 'delete'])('is built again without a guide after: %s', async (action) => {
    const guide = await create('tour');
    await publish(guide);
    await worker.run();
    if (action === 'delete') await ok('DELETE', `/guides/${guide.id}`);
    else await act(guide, action);
    await worker.run();
    expect(await live()).toMatchObject({ number: 2, flows: [] });
  });

  it('is not built when people would see no difference', async () => {
    const guide = await create('tour');
    await act(guide, 'archive');
    await act(guide, 'unarchive');
    await ok('DELETE', `/guides/${guide.id}`);
    expect(await list()).toEqual([]);
  });

  it('follows theme, limits and languages', async () => {
    const settings: ReleaseSettings = {
      theme: { accentColor: '#112233', fontFamily: 'Cairo', radius: 4 },
      frequency: { maxPerDay: 3 },
      languages: { main: { code: 'fr', direction: 'ltr' }, others: [{ code: 'ar', direction: 'rtl' }, { code: 'en', direction: 'ltr' }] },
    };
    const { theme, frequency, languages } = settings;
    for (const change of [{ theme }, { frequency }, { languages }]) {
      const before = (await list()).length;
      await ok('PATCH', '/release-settings', change);
      await worker.run();
      expect(await list()).toHaveLength(before + 1);
    }
    expect(await ok('GET', '/release-settings')).toEqual(settings);
    expect(await live()).toMatchObject({ theme, frequency, languages: { main: languages.main, translations: languages.others.map((language) => ({ ...language, texts: {} })) } });
    expect(await ok('PATCH', '/release-settings', { frequency: {}, languages: { main: languages.main, others: [] } })).toEqual({
      theme,
      frequency: {},
      languages: { main: languages.main, others: [] },
    });
    expect((await send('PATCH', '/release-settings', { theme: { ...theme, fontFamily: 'x; } body { display: none' } })).status).toBe(400);
  });
});

describe('a build that fails', () => {
  /** One release that works, and a change that waits. */
  async function changed() {
    const guide = await saveTitle(await create('tour'), 'Old');
    await publish(guide);
    await worker.run();
    await publish(await saveTitle(guide, 'New'));
    return (await pointer())!;
  }

  it.each([['release file', RELEASE_FILE], ['pointer', POINTER_FILE]])('leaves the previous release working, and is tried again: %s', async (_, file) => {
    const before = await changed();
    const broken = breakStorage(file);
    await worker.run();
    expect(await pointer()).toEqual(before);
    expect(await titles()).toEqual(['Old']);
    const [waiting, working] = await list();
    expect(waiting).toMatchObject({ number: 2, state: 'queued', isLive: false, error: 'The release could not be built.', finishedAt: null });
    expect(working).toMatchObject({ number: 1, state: 'ready', isLive: true, requestedBy: 'Kim Editor' });

    broken.mockRestore();
    // Not at once.
    await worker.run();
    expect(await pointer()).toEqual(before);
    await later();
    await worker.run();
    expect(await titles()).toEqual(['New']);
    expect((await list())[0]).toMatchObject({ number: 2, state: 'ready', isLive: true, error: null });
  });

  it('is reported after the last attempt, and can be asked for again', async () => {
    const before = await changed();
    const broken = breakStorage(RELEASE_FILE);
    for (let attempt = 0; attempt < 8; attempt++) {
      expect((await list())[0]!.state).toBe('queued');
      await worker.run();
      await later();
    }
    expect((await list())[0]).toMatchObject({ number: 2, state: 'failed', error: 'The release could not be built.', finishedAt: expect.any(String) as string });
    await worker.run();
    expect(await pointer()).toEqual(before);

    broken.mockRestore();
    expect(await ok('POST', '/releases')).toMatchObject({ number: 3, state: 'queued' });
    await worker.run();
    expect(await titles()).toEqual(['New']);
  });

  it('is reported at once when the content is the reason, with the name of the guide', async () => {
    const before = await changed();
    const old = await create('tour', 'From an old version');
    await admin.query(
      `with version as (insert into content_versions (project_id, item_id, number, body, draft_revision) values ($1, $2, 1, '{}', 1) returning id)
       update content_items set stage = 'published', live_version_id = version.id from version where content_items.id = $2`,
      [project, old.id],
    );
    await worker.run();
    expect((await list())[0]).toMatchObject({ number: 2, state: 'failed', error: expect.stringMatching(/^"From an old version" cannot be shown: /) as string });
    expect(await pointer()).toEqual(before);
  });

  it('is taken over when its instance disappears', async () => {
    await changed();
    await admin.query(`update releases set state = 'building', attempts = 1, started_at = now() where project_id = $1 and number = 2`, [project]);
    await worker.run();
    expect(await titles()).toEqual(['Old']);
    await later();
    await worker.run();
    expect(await titles()).toEqual(['New']);
  });

  // Deleting a large workspace holds this lock for minutes.
  it('holds up no other project while its own is being deleted', async () => {
    const deleting = project;
    await publish(await saveTitle(await create('tour'), 'Hello'));
    await admin.query(`update releases set state = 'building', attempts = 1, started_at = now() - interval '1 hour' where project_id = $1`, [deleting]);
    await admin.query(`insert into releases (project_id, number) values ($1, 2)`, [deleting]);
    project = await newProject();
    await publish(await saveTitle(await create('tour'), 'Other'));

    await admin.query('begin');
    try {
      await admin.query('select from projects where id = $1 for update', [deleting]);
      await worker.run();
      expect(await titles()).toEqual(['Other']);
    } finally {
      await admin.query('rollback');
    }
    // The deletion failed in the end: its releases go on.
    project = deleting;
    await worker.run();
    expect(await titles()).toEqual(['Hello']);
  });
});

describe('at the same time', () => {
  it('two publishes end with the newest content live', async () => {
    const [one, two] = await Promise.all([create('tour'), create('tour')]);
    await Promise.all([saveTitle(one, 'One'), saveTitle(two, 'Two')]);
    const releases = await Promise.all([publish(one), publish(two)]);
    expect(releases.map(({ number }) => number).sort()).toEqual([1, 2]);
    await Promise.all([worker.run(), worker.run()]);
    expect(await titles()).toEqual(['One', 'Two']);
    // The first request was replaced before anyone built it.
    expect(await list()).toMatchObject([{ number: 2, state: 'ready', isLive: true }]);
  });

  /** Stops the next build of this project just before it uploads. */
  function holdBuild() {
    const write = storage.write.bind(storage);
    let release!: () => void;
    let reached!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const started = new Promise<void>((resolve) => (reached = resolve));
    const spy = vi.spyOn(storage, 'write').mockImplementation(async (...args) => {
      if (args[1].startsWith(project) && RELEASE_FILE.test(args[1])) {
        reached();
        await held;
      }
      return write(...args);
    });
    return { started, release, spy };
  }

  it('a publish during a build waits for it, and ends up live', async () => {
    const guide = await saveTitle(await create('tour'), 'First');
    await publish(guide);
    const hold = holdBuild();
    const building = worker.run();
    await hold.started;
    await publish(await saveTitle(guide, 'Second'));
    // Another instance: one build at a time for each project.
    await worker.run();
    expect(await list()).toMatchObject([{ number: 2, state: 'queued' }, { number: 1, state: 'building' }]);
    hold.release();
    await building;
    expect(await titles()).toEqual(['Second']);
    expect(await list()).toMatchObject([{ number: 2, state: 'ready', isLive: true }, { number: 1, state: 'ready', isLive: false }]);
  });

  it('a build that was overtaken does not move the pointer back', async () => {
    const guide = await saveTitle(await create('tour'), 'First');
    await publish(guide);
    await worker.run();
    const first = await pointer();
    await publish(await saveTitle(guide, 'Second'));
    const hold = holdBuild();
    const building = worker.run();
    await hold.started;
    await ok('POST', '/releases/1/restore');
    hold.release();
    await building;
    expect(await pointer()).toEqual(first);
    expect(await list()).toMatchObject([{ number: 1, isLive: true }]);
  });
});

describe('an earlier release', () => {
  it('can be made live again, until the next change', async () => {
    const guide = await saveTitle(await create('tour'), 'First');
    await publish(guide);
    await worker.run();
    const first = await pointer();
    await publish(await saveTitle(guide, 'Second'));
    await worker.run();
    expect(await titles()).toEqual(['Second']);

    expect(await ok<ReleaseInfo>('POST', '/releases/1/restore')).toMatchObject({ number: 1, isLive: true });
    expect(await pointer()).toEqual(first);
    expect(await list()).toMatchObject([{ number: 2, isLive: false }, { number: 1, isLive: true }]);
    await ok('POST', '/releases');
    await worker.run();
    expect(await titles()).toEqual(['Second']);
  });

  it('must have been built', async () => {
    await publish(await create('tour'));
    expect((await send('POST', '/releases/1/restore')).status).toBe(404);
    expect((await send('POST', '/releases/9/restore')).status).toBe(404);
  });

  it('is not live when its pointer could not be written', async () => {
    const guide = await create('tour');
    await publish(guide);
    await worker.run();
    await ok('POST', '/releases');
    await worker.run();
    breakStorage(POINTER_FILE);
    expect((await send('POST', '/releases/1/restore')).status).toBe(500);
    expect(await list()).toMatchObject([{ number: 2, isLive: true }, { number: 1, isLive: false }]);
  });
});

it('one project cannot publish or see what belongs to another', async () => {
  const guide = await create('tour');
  await publish(guide);
  await worker.run();
  const mine = project;
  project = await newProject();
  expect((await send('POST', '/publish', { itemIds: [guide.id] })).status).toBe(404);
  expect((await send('POST', '/publish/check', { itemIds: [guide.id] })).status).toBe(404);
  expect((await send('POST', '/releases/1/restore')).status).toBe(404);
  expect(await list()).toEqual([]);

  await admin.query('delete from memberships where project_id = $1 and account_id = $2', [mine, kim.id]);
  project = mine;
  for (const [method, path] of [['GET', '/releases'], ['POST', '/releases'], ['POST', '/releases/1/restore'], ['GET', '/release-settings'], ['PATCH', '/release-settings']] as const) {
    expect({ path, status: (await send(method, path)).status }).toEqual({ path, status: 404 });
  }
  expect((await send('GET', '/releases', undefined, { as: sam })).status).toBe(200);
});
