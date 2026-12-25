import type { ApiErrorBody, ElementTarget, Guide, GuideDraft, StudioElement, StudioGuide, StudioLink, StudioSession, StudioSlot } from '@fnara/contracts';
import { Client } from 'pg';
import { loadEnv } from '../env.js';
import { blockedBy, onlyLocal, processId, signUp } from '../testing/local-stack.js';
import { captureLogs } from '../testing/test-app.js';
import { startWorkspace } from '../testing/workspace.js';
import { StudioCleanup } from './studio-cleanup.js';
import { hashToken } from './studio-tokens.js';

// Against the local stack (`pnpm dev:db`), from the dashboard's link to what the studio may do on the website.
const env = loadEnv();
onlyLocal(env);
const SITE = 'https://app.example.com';
const SECOND = 'https://shop.example.com';

let workspace: Awaited<ReturnType<typeof startWorkspace>>;
/** A second connection, to hold locks. */
let other: Client;
beforeAll(async () => {
  // The limits have tests of their own.
  workspace = await startWorkspace(env, { studioLimits: { links: 10_000, failedStarts: 10_000 } });
  other = new Client({ connectionString: process.env.DATABASE_URL });
  await other.connect();
});
beforeEach(async () => {
  await workspace.newProject();
  await workspace.admin.query('insert into allowed_origins values ($1, $2)', [workspace.project(), SECOND]);
});
afterAll(async () => {
  await other?.end();
  await workspace?.stop();
});

const picked: StudioElement = { selectors: [{ kind: 'testid', value: 'save' }], grade: 'stable' };
const nothing: ElementTarget = { selectors: [], grade: 'missing' };
const STEP: StudioSlot = { kind: 'step', stepId: 'welcome', field: 'element' };

type Tour = Extract<Guide, { type: 'tour' }>;
const tour = () => workspace.ok<Tour>('POST', '/guides', { type: 'tour', name: 'Tour' });
const get = <G extends Guide>(id: string) => workspace.ok<G>('GET', `/guides/${id}`);
const link = (guideId: string, slot: StudioSlot = STEP, pageUrl = `${SITE}/pricing`) =>
  workspace.send<StudioLink & ApiErrorBody>('POST', `/guides/${guideId}/studio-links`, { pageUrl, slot });
const tokenOf = ({ url }: StudioLink) => url.split('fnara-studio=')[1]!;

async function studio<T = StudioGuide>(path: string, body: object, { origin = SITE, projectKey = `pk_${workspace.project()}` } = {}) {
  const response = await workspace.call(`/sdk/studio/${path}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ projectKey, ...body }),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : undefined) as T & ApiErrorBody };
}
const start = (token: string, from?: Parameters<typeof studio>[2]) => studio<StudioSession>('start', { token }, from);
const pick = (session: string, element: StudioElement = picked, from?: Parameters<typeof studio>[2]) => studio('element', { session, element }, from);
const read = (session: string, from?: Parameters<typeof studio>[2]) => studio('guide', { session }, from);

/** A guide with a link for its first step. */
async function linked(slot: StudioSlot = STEP) {
  const guide = await tour();
  const { body } = await link(guide.id, slot);
  return { guide, token: tokenOf(body) };
}
async function opened(slot: StudioSlot = STEP) {
  const { guide, token } = await linked(slot);
  const { status, body } = await start(token);
  expect(status).toBe(200);
  return { guide, token, session: body.session };
}
const rows = async () => (await workspace.admin.query('select * from builder_sessions where project_id = $1', [workspace.project()])).rows as Record<string, unknown>[];
/** Saves straight into the database what an editor could save. */
const change = (id: string, edit: (draft: GuideDraft<'tour'>) => void, client = workspace.admin) =>
  client.query<{ draft: GuideDraft<'tour'> }>('select draft from content_items where id = $1', [id]).then(async ({ rows: [item] }) => {
    edit(item!.draft);
    await client.query('update content_items set draft = $2, draft_revision = draft_revision + 1 where id = $1', [id, JSON.stringify(item!.draft)]);
  });

describe('a link', () => {
  it('holds the token in the fragment, and the database only its hash, for 5 minutes', async () => {
    const guide = await tour();
    const { status, body } = await link(guide.id, STEP, `${SITE}/a?b=1#/route`);
    expect(status).toBe(201);
    expect(Object.keys(body)).toEqual(['url']);
    expect(body.url).toMatch(/^https:\/\/app\.example\.com\/a\?b=1#\/route&fnara-studio=[\w-]{43}$/);
    const [row] = await rows();
    expect(row).toMatchObject({ flow_id: guide.id, origin: SITE, slot: STEP, token_hash: hashToken(tokenOf(body)), used_at: null, session_hash: null });
    const left = (row!.expires_at as Date).getTime() - Date.now();
    expect(left).toBeGreaterThan(4 * 60_000);
    expect(left).toBeLessThanOrEqual(5 * 60_000 + 1_000);
    expect(JSON.stringify(row)).not.toContain(tokenOf(body));
  });

  it('is only for an allowed website, over https or on this computer', async () => {
    const guide = await tour();
    await workspace.admin.query(`insert into allowed_origins values ($1, 'http://localhost:4200'), ($1, 'http://plain.example.com')`, [workspace.project()]);
    expect((await link(guide.id, STEP, 'http://localhost:4200/a')).status).toBe(201);
    for (const pageUrl of [
      'https://other.test', 'http://app.example.com', 'http://plain.example.com', `${SITE}:8443`, `${SITE}.`, 'https://kim@app.example.com',
      'https://app.example.com@other.test', 'javascript:alert(1)', 'blob:https://app.example.com/1', 'ftp://app.example.com',
    ]) {
      const { status, body } = await link(guide.id, STEP, pageUrl);
      expect([status, body.fields[0]?.path], pageUrl).toEqual([400, 'pageUrl']);
    }
    expect(await rows()).toHaveLength(1);
  });

  it('is only for a slot that the guide has, and for a guide of this workspace that is not archived', async () => {
    const guide = await tour();
    for (const slot of [{ kind: 'trigger' }, { kind: 'step', stepId: 'gone', field: 'element' }, { kind: 'step', stepId: 'welcome', field: 'reveal' }, { kind: 'item', itemId: 'first' }] as StudioSlot[]) {
      expect((await link(guide.id, slot)).status, JSON.stringify(slot)).toBe(409);
    }
    expect((await link(crypto.randomUUID())).status).toBe(404);
    await workspace.ok('POST', `/guides/${guide.id}/archive`);
    expect((await link(guide.id)).status).toBe(409);
    await workspace.newProject();
    expect((await link(guide.id)).status).toBe(404);
    expect(await rows()).toEqual([]);
  });

  it('needs a member of the workspace', async () => {
    const guide = await tour();
    const stranger = await signUp(env, `stranger-${crypto.randomUUID()}@example.com`);
    const response = await workspace.call(`/v1/projects/${workspace.project()}/guides/${guide.id}/studio-links`, {
      method: 'POST',
      headers: { authorization: `Bearer ${stranger.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ pageUrl: SITE, slot: STEP }),
    });
    expect(response.status).toBe(404);
    await workspace.admin.query('delete from auth.users where id = $1', [stranger.id]);
  });
});

describe('the start of a session', () => {
  it('answers the guide and the slot, without anything about people', async () => {
    const { guide, token } = await linked();
    const { status, body } = await start(token);
    expect(status).toBe(200);
    expect(body).toEqual({ session: expect.stringMatching(/^[\w-]{43}$/) as string, guide: { name: 'Tour', type: 'tour', draft: guide.draft }, slot: STEP, expiresInSeconds: expect.any(Number) as number });
    expect(body.expiresInSeconds).toBeGreaterThan(3_500);
    expect(body.expiresInSeconds).toBeLessThanOrEqual(3_600);
    const [row] = await rows();
    expect(row).toMatchObject({ session_hash: hashToken(body.session) });
    expect(row!.used_at).not.toBeNull();
    expect(JSON.stringify(row)).not.toContain(body.session);
  });

  it('works once, and says the same about a used, an expired and a made-up token', async () => {
    const used = await opened();
    const expired = await linked();
    await workspace.admin.query('update builder_sessions set expires_at = now() where token_hash = $1', [hashToken(expired.token)]);
    const never = await start('never-existed');
    expect(never.status).toBe(401);
    expect(never.body.message).toContain('Open on your site');
    expect(await start(used.token)).toEqual(never);
    expect(await start(expired.token)).toEqual(never);
    // A session token is no link.
    expect(await start(used.session)).toEqual(never);
    // And a link is no session.
    expect((await read((await linked()).token)).status).toBe(401);
  });

  it('gives one of two exchanges at the same moment the session', async () => {
    const { token } = await linked();
    await other.query('begin');
    await other.query('select from builder_sessions where token_hash = $1 for update', [hashToken(token)]);
    const both = Promise.all([start(token), start(token)]);
    await vi.waitFor(async () => {
      const { rows } = await workspace.admin.query(`select from pg_stat_activity where application_name = 'fnara-api' and wait_event_type = 'Lock'`);
      expect(rows).toHaveLength(2);
    }, 4_000);
    await other.query('commit');
    expect((await both).map(({ status }) => status).sort()).toEqual([200, 401]);
  });

  it('is only for the website and the workspace of the link, and another does not use it up', async () => {
    const { token } = await linked();
    const never = await start('never-existed');
    expect(await start(token, { origin: SECOND })).toEqual(never);
    expect((await start(token, { origin: 'https://other.test' })).status).toBe(403);

    const first = workspace.project();
    await workspace.newProject();
    const second = workspace.project();
    expect((await start(token, { projectKey: `pk_${second}` })).status).toBe(401);
    expect((await start(token, { projectKey: `pk_${first}` })).status).toBe(200);
  });

  it.each(['member', 'guide', 'archived', 'website'])('fails when the %s went in the meantime', async (gone) => {
    const { guide, token } = await linked();
    await remove(gone, guide.id);
    expect(await start(token)).toEqual(await start('never-existed'));
  });
});

/** Straight in the database, so that the cached keys and websites of the guard stay as they are. */
async function remove(what: string, guideId: string, client = workspace.admin) {
  const project = workspace.project();
  if (what === 'member') await client.query('delete from memberships where project_id = $1', [project]);
  if (what === 'guide') await client.query('delete from content_items where id = $1', [guideId]);
  if (what === 'archived') await client.query(`update content_items set stage = 'archived' where id = $1`, [guideId]);
  if (what === 'website') await client.query('delete from allowed_origins where project_id = $1 and origin = $2', [project, SITE]);
}

describe('a session', () => {
  it('reads its guide and sets the element of its slot, and nothing else', async () => {
    const { guide, session } = await opened();
    const second = await tour();
    // Fields that name something else are dropped.
    const { status, body } = await studio('element', { session, element: picked, guideId: second.id, slot: { kind: 'trigger' } });
    expect(status).toBe(200);
    const saved = await get<Tour>(guide.id);
    expect(saved.draft.content.steps[0]).toEqual({ ...guide.draft.content.steps[0], element: picked, placement: 'auto' });
    expect(saved).toMatchObject({ revision: guide.revision + 1, savedBy: 'Kim', stage: 'draft' });
    expect(saved.draft.targeting).toEqual(guide.draft.targeting);
    expect(body.guide.draft).toEqual(saved.draft);
    expect((await read(session)).body).toEqual({ guide: body.guide, slot: STEP, expiresInSeconds: expect.any(Number) as number });
    expect(await get(second.id)).toEqual(second);
    // It is no sign-in.
    const asMember = await workspace.call(`/v1/projects/${workspace.project()}/guides`, { headers: { authorization: `Bearer ${session}` } });
    expect(asMember.status).toBe(401);
  });

  it('saves a fragile element, and none that was not found', async () => {
    const { guide, session } = await opened();
    expect((await pick(session, { ...picked, grade: 'fragile' })).status).toBe(200);
    for (const element of [{ ...picked, grade: 'missing' }, { ...picked, selectors: [] }, { ...picked, extra: 1 }]) {
      expect((await pick(session, element as StudioElement)).status).toBe(400);
    }
    expect((await get(guide.id)).revision).toBe(guide.revision + 1);
  });

  const wrong = async (session: string, from?: Parameters<typeof studio>[2]) => {
    const answers = [await read(session, from), await pick(session, picked, from)];
    const never = await read('never-existed');
    expect(never.status).toBe(401);
    expect(answers).toEqual([never, never]);
  };

  it('ends by itself after an hour', async () => {
    const { guide, session } = await opened();
    await workspace.admin.query('update builder_sessions set session_expires_at = now() where session_hash = $1', [hashToken(session)]);
    await wrong(session);
    expect((await get(guide.id)).revision).toBe(guide.revision);
  });

  it('can be ended', async () => {
    const { session } = await opened();
    expect((await studio('end', { session }, { origin: SECOND })).status).toBe(204);
    expect((await read(session)).status).toBe(200);
    expect((await studio('end', { session })).status).toBe(204);
    expect((await studio('end', { session })).status).toBe(204);
    expect((await studio('end', { session: 'never-existed' })).status).toBe(204);
    await wrong(session);
  });

  it('works only on its website and with the key of its workspace', async () => {
    const { session } = await opened();
    await wrong(session, { origin: SECOND });
    const first = workspace.project();
    await workspace.newProject();
    const answer = await read(session);
    expect(answer.status).toBe(401);
    expect((await read(session, { projectKey: `pk_${first}` })).status).toBe(200);
  });

  it.each(['member', 'guide', 'archived', 'website'])('stops when the %s goes', async (gone) => {
    const { guide, session } = await opened();
    await remove(gone, guide.id);
    await wrong(session);
  });

  it.each(['member', 'guide', 'archived'])('saves nothing when the %s goes while it saves', async (gone) => {
    const { guide, session } = await opened();
    await other.query('begin');
    await remove(gone, guide.id, other);
    const saving = pick(session);
    // Deleting a member does not lock the guide, so there the save waits at the membership.
    await blockedBy(workspace.admin, await processId(other));
    await other.query('commit');
    expect((await saving).status).toBe(401);
    const { rows: items } = await workspace.admin.query<{ revision: number }>('select draft_revision as revision from content_items where id = $1', [guide.id]);
    expect(items[0]?.revision).toBe(gone === 'guide' ? undefined : guide.revision);
  });
});

// Deleting an account locks it, then its memberships, then the guides it saved. Deleting a workspace locks the
// memberships before the guides. Whoever takes them in another order can deadlock with that. `nowait` shows at once
// whether the API holds a lock that comes later in the order, so no test waits for Postgres to find a deadlock.
describe('the order of locks', () => {
  const lockGuide = (id: string) => other.query('select from content_items where id = $1 for update nowait', [id]);

  it.each(['link', 'save'])('lets a workspace be deleted while a %s is under way', async (what) => {
    const { guide, session } = await opened();
    const project = workspace.project();
    await other.query('begin');
    try {
      await other.query('delete from memberships where project_id = $1', [project]);
      const waiting: Promise<{ status: number }> = what === 'link' ? link(guide.id) : pick(session);
      await blockedBy(workspace.admin, await processId(other));
      await lockGuide(guide.id);
      await other.query('delete from projects where id = $1', [project]);
      await other.query('commit');
      expect((await waiting).status).toBe(what === 'link' ? 404 : 401);
    } finally {
      await other.query('rollback');
    }
  });

  it('takes the account before the membership when it saves', async () => {
    const { session } = await opened();
    const project = workspace.project();
    const { rows: members } = await workspace.admin.query<{ id: string }>('select account_id as id from memberships where project_id = $1', [project]);
    await other.query('begin');
    let saving: ReturnType<typeof pick> | undefined;
    try {
      await other.query('select from accounts where id = $1 for update', [members[0]!.id]);
      saving = pick(session);
      await blockedBy(workspace.admin, await processId(other));
      await other.query('select from memberships where project_id = $1 for update nowait', [project]);
    } finally {
      await other.query('rollback');
    }
    expect((await saving).status).toBe(200);
  });
});

describe('saving while a colleague saves', () => {
  it('keeps both, and tells the colleague who is behind', async () => {
    const { guide, session } = await opened();
    await workspace.ok('PUT', `/guides/${guide.id}/draft`, { revision: guide.revision, draft: { ...guide.draft, content: { ...guide.draft.content, showBack: false } } });
    expect((await pick(session)).status).toBe(200);
    const saved = await get<Tour>(guide.id);
    expect([saved.draft.content.showBack, saved.draft.content.steps[0]!.element]).toEqual([false, picked]);
    const stale = await workspace.send('PUT', `/guides/${guide.id}/draft`, { revision: guide.revision + 1, draft: guide.draft });
    expect(stale.status).toBe(409);
  });

  it('waits for a save that is under way, and builds on it', async () => {
    const { guide, session } = await opened();
    await other.query('begin');
    await change(guide.id, (draft) => (draft.content.showBack = false), other);
    const saving = pick(session);
    await blockedBy(workspace.admin, await processId(other));
    await other.query('commit');
    expect((await saving).status).toBe(200);
    const saved = await get<Tour>(guide.id);
    expect([saved.draft.content.showBack, saved.draft.content.steps[0]!.element, saved.revision]).toEqual([false, picked, guide.revision + 2]);
  });

  it('says so when the step is gone, and changes nothing', async () => {
    const { guide, session } = await opened();
    await change(guide.id, (draft) => (draft.content.steps[0]!.id = 'renamed'));
    const { status, body } = await pick(session);
    expect([status, body.code]).toEqual([409, 'conflict']);
    expect((await get(guide.id)).revision).toBe(guide.revision + 1);
  });
});

describe('every slot', () => {
  const trigger = { type: 'element', element: nothing } as const;
  it.each([
    ['tour', { kind: 'trigger' }],
    ['tour', { kind: 'step', stepId: 'welcome', field: 'element' }],
    ['tour', { kind: 'step', stepId: 'welcome', field: 'reveal' }],
    ['tour', { kind: 'step', stepId: 'welcome', field: 'skipWhen' }],
    ['hotspot', { kind: 'hotspot', hotspotId: 'first' }],
    ['checklist', { kind: 'item', itemId: 'first' }],
  ] as [Guide['type'], StudioSlot][])('is saved, and refused once it is gone: %s %o', async (type, slot) => {
    const made = await workspace.ok<Guide>('POST', '/guides', { type, name: 'Guide' });
    const draft = structuredClone(made.draft) as unknown as {
      targeting: { trigger: object };
      content: { steps: object[]; items: { doneWhen: object }[] };
    };
    if (slot.kind === 'trigger') draft.targeting.trigger = trigger;
    if (slot.kind === 'step') Object.assign(draft.content.steps[0]!, { reveal: { action: 'click', element: nothing }, skipWhen: { is: 'present', element: nothing } });
    if (slot.kind === 'item') draft.content.items[0]!.doneWhen = { type: 'element_clicked', element: nothing };
    await workspace.ok('PUT', `/guides/${made.id}/draft`, { revision: made.revision, draft });

    const { body } = await link(made.id, slot);
    const session = (await start(tokenOf(body))).body.session;
    const saved = await pick(session);
    expect(saved.status).toBe(200);
    expect(JSON.stringify(saved.body.guide.draft)).toContain(JSON.stringify(picked.selectors));

    // The whole part goes: the trigger, the step, the hotspot or the item.
    await workspace.admin.query('update content_items set draft = $2 where id = $1', [made.id, JSON.stringify(made.draft).replaceAll('"welcome"', '"w2"').replaceAll('"first"', '"f2"')]);
    expect((await pick(session)).status).toBe(409);
  });
});

it('writes no token to the logs', async () => {
  const logs = captureLogs();
  try {
    const { token, session } = await opened();
    await pick(session);
    await start(token);
    await studio('end', { session });
    await read(session);
    for (const secret of [token, session]) {
      expect(logs.text()).not.toContain(secret);
      expect(logs.text()).not.toContain(hashToken(secret));
    }
  } finally {
    logs.stop();
  }
});

it('removes the links and sessions that are over, and only those', async () => {
  const waiting = await linked();
  const open = await opened();
  const ended = await opened();
  await studio('end', { session: ended.session });
  const late = await linked();
  await workspace.admin.query('update builder_sessions set expires_at = now() where token_hash = $1', [hashToken(late.token)]);
  const ranOut = await opened();
  await workspace.admin.query('update builder_sessions set session_expires_at = now() where token_hash = $1', [hashToken(ranOut.token)]);
  // A used link stays while its session runs, although the link itself is past its time.
  await workspace.admin.query('update builder_sessions set expires_at = now() where token_hash = $1', [hashToken(open.token)]);

  await workspace.app.get(StudioCleanup).run();
  expect((await rows()).map((row) => row.token_hash).sort()).toEqual([hashToken(waiting.token), hashToken(open.token)].sort());
});
