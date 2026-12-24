import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ApiErrorBody, Invitation, Member, MemberRole, ProjectKey, Workspace } from '@fnara/contracts';
import { Client } from 'pg';
import type { MockInstance } from 'vitest';
import { Mailer } from '../email/mailer.js';
import { loadEnv } from '../env.js';
import { onlyLocal, signUp as signUpWith } from '../testing/local-stack.js';
import { SdkController } from '../testing/sdk.controller.js';
import { startApp } from '../testing/test-app.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
const env = loadEnv();
onlyLocal(env);
const run = crypto.randomUUID();
const invited = `invited-${run}@example.com`;

interface Person {
  id: string;
  email: string;
  token: string;
}
const signUp = async (name: string): Promise<Person> => {
  const email = `${name}-${run}@example.com`;
  return { email, ...(await signUpWith(env, email)) };
};

const admin = new Client({ connectionString: process.env.DATABASE_URL });
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let send: MockInstance<Mailer['send']>;
let owner: Person;
let editor: Person;
/** Belongs to no workspace, unless a test says so. */
let other: Person;
/** Signed up with the address that is invited. */
let guest: Person;

beforeAll(async () => {
  await admin.connect();
  [owner, editor, other, guest] = await Promise.all(['owner', 'editor', 'other', 'invited'].map(signUp)) as [Person, Person, Person, Person];
  ({ app, call } = await startApp(env, { controllers: [SdkController], emailLimits: { sender: 1_000, recipient: 1_000 } }));
  send = vi.spyOn(app.get(Mailer), 'send');
});
beforeEach(() => send.mockReset().mockResolvedValue());

afterAll(async () => {
  await app?.close();
  await admin.query('delete from projects where name like $1', [`%${run}`]);
  await admin.query('delete from auth.users where email like $1', [`%${run}@example.com`]);
  await admin.end();
});

async function request<T = ApiErrorBody>(who: Person | undefined, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const response = await call(path, {
    method,
    headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${who.token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : undefined) as T };
}

/** A workspace with these members, made without the API. */
async function workspace(members: [Person, MemberRole][] = [[owner, 'owner'], [editor, 'editor']]) {
  const id = crypto.randomUUID();
  await admin.query('insert into projects (id, name) values ($1, $2)', [id, `Acme ${run}`]);
  for (const [person, role] of members) await admin.query('insert into memberships values ($1, $2, $3)', [id, person.id, role]);
  return `/v1/projects/${id}`;
}
const idOf = (path: string) => path.split('/')[3]!;

async function roles(path: string): Promise<Record<string, MemberRole>> {
  const { rows } = await admin.query<{ account_id: string; role: MemberRole }>('select account_id, role from memberships where project_id = $1', [idOf(path)]);
  return Object.fromEntries(rows.map((row) => [row.account_id, row.role]));
}

const invite = async (path: string, role: MemberRole = 'editor', email = invited) => {
  const { status, body } = await request<Invitation>(owner, 'POST', `${path}/invitations`, { email, role });
  expect(status).toBe(201);
  return body;
};
/** From the last email. */
const token = () => /#token=([\w-]+)/.exec(send.mock.lastCall![0].text)![1]!;
const accept = (who: Person | undefined, given = token()) => request<Workspace & ApiErrorBody>(who, 'POST', '/v1/invitations/accept', { token: given });

/** Holds the project and its members until all requests wait, so that they really run at once, after `change`. */
async function atOnce(path: string, requests: (() => Promise<{ status: number }>)[], change?: () => Promise<unknown>) {
  await admin.query('begin');
  try {
    await admin.query('select from projects where id = $1 for no key update', [idOf(path)]);
    await admin.query('select from memberships where project_id = $1 for update', [idOf(path)]);
    const answers = Promise.all(requests.map((start) => start()));
    await vi.waitFor(async () => expect((await admin.query('select from pg_locks where not granted')).rowCount).toBeGreaterThanOrEqual(requests.length), { timeout: 4000 });
    await change?.();
    await admin.query('commit');
    return (await answers).map((answer) => answer.status);
  } catch (error) {
    await admin.query('rollback');
    throw error;
  }
}

describe('who may do what', () => {
  // The workspace has an owner, an editor, a second editor (`other`) and an open invitation.
  const people = { owner: () => owner, editor: () => editor, stranger: () => guest, 'nobody signed in': () => undefined };
  type Statuses = Record<keyof typeof people, number>;
  const anyone: Omit<Statuses, 'owner' | 'editor'> = { stranger: 404, 'nobody signed in': 401 };
  const both = (status: number): Statuses => ({ owner: status, editor: status, ...anyone });
  const ownerOnly = (status: number): Statuses => ({ owner: status, editor: 403, ...anyone });

  const endpoints: [string, string, unknown, Statuses][] = [
    ['GET', '', undefined, both(200)],
    ['PATCH', '', { name: `New ${run}` }, both(200)],
    ['DELETE', '', undefined, ownerOnly(204)],
    ['GET', '/members', undefined, both(200)],
    ['PATCH', '/members/OTHER', { role: 'owner' }, ownerOnly(200)],
    ['DELETE', '/members/OTHER', undefined, ownerOnly(204)],
    // The owner is the last one.
    ['POST', '/leave', undefined, { owner: 409, editor: 204, ...anyone }],
    ['GET', '/invitations', undefined, ownerOnly(200)],
    ['POST', '/invitations', { email: `new-${run}@example.com`, role: 'editor' }, ownerOnly(201)],
    ['POST', '/invitations/INVITATION/resend', undefined, ownerOnly(200)],
    ['DELETE', '/invitations/INVITATION', undefined, ownerOnly(204)],
  ];

  describe.each(endpoints)('%s /v1/projects/:projectId%s', (method, route, body, statuses) => {
    it.each(Object.entries(statuses) as [keyof typeof people, number][])('%s: %i', async (who, status) => {
      const path = await workspace([[owner, 'owner'], [editor, 'editor'], [other, 'editor']]);
      const { id } = await invite(path);
      const answer = await request(people[who](), method, path + route.replace('OTHER', other.id).replace('INVITATION', id), body);
      expect(answer.status).toBe(status);
    });
  });

  it('needs a sign-in, and no role, to list, create and accept', async () => {
    expect((await request(undefined, 'GET', '/v1/projects')).status).toBe(401);
    expect((await request(undefined, 'POST', '/v1/projects', { name: run, website: 'https://example.com' })).status).toBe(401);
    expect((await accept(undefined, 'x')).status).toBe(401);
  });

  it('never reaches the members and invitations of another workspace', async () => {
    const theirs = await workspace([[other, 'owner'], [editor, 'editor']]);
    const id = crypto.randomUUID();
    await admin.query(`insert into invitations (id, project_id, email, role, token_hash, expires_at) values ($1, $2, $3, 'editor', $4, now() + interval '1 day')`, [id, idOf(theirs), invited, `hash-${id}`]);
    const mine = await workspace([[owner, 'owner']]);
    const answers = await Promise.all([
      request(owner, 'PATCH', `${mine}/members/${editor.id}`, { role: 'owner' }),
      request(owner, 'DELETE', `${mine}/members/${editor.id}`),
      request(owner, 'POST', `${mine}/invitations/${id}/resend`),
      request(owner, 'DELETE', `${mine}/invitations/${id}`),
    ]);
    expect(answers.map((a) => a.status)).toEqual([404, 404, 404, 404]);
    expect(send).not.toHaveBeenCalled();
    expect(await roles(theirs)).toEqual({ [other.id]: 'owner', [editor.id]: 'editor' });
    expect((await request<Invitation[]>(other, 'GET', `${theirs}/invitations`)).body).toMatchObject([{ id }]);
  });
});

describe('a workspace', () => {
  it('is created with its owner, first website, main language and public key', async () => {
    const { status, body } = await request<Workspace>(other, 'POST', '/v1/projects', { name: ` Mine ${run} `, website: 'https://App.example.com:443/login?next=/#top' });
    expect(status).toBe(201);
    expect(body).toEqual({ id: expect.any(String) as string, name: `Mine ${run}`, role: 'owner' });

    const path = `/v1/projects/${body.id}`;
    expect(await roles(path)).toEqual({ [other.id]: 'owner' });
    expect((await admin.query('select origin from allowed_origins where project_id = $1', [body.id])).rows).toEqual([{ origin: 'https://app.example.com' }]);
    expect((await admin.query('select code, is_main from project_languages where project_id = $1', [body.id])).rows).toEqual([{ code: 'en', is_main: true }]);
    const keys = (await request<ProjectKey[]>(other, 'GET', `${path}/keys`)).body;
    expect(keys).toEqual([{ kind: 'public', value: expect.stringMatching(/^pk_/) as string, createdAt: expect.any(String) as string, validUntil: null }]);
    expect((await request<Workspace[]>(other, 'GET', '/v1/projects')).body).toContainEqual({ ...body, website: 'https://app.example.com', guides: 0 });
    expect((await request<Workspace[]>(guest, 'GET', '/v1/projects')).body).toEqual([]);
  });

  it('says what is wrong with the name and the website', async () => {
    const { status, body } = await request(owner, 'POST', '/v1/projects', { name: ' ', website: 'https://*.example.com' });
    expect(status).toBe(400);
    expect(body.fields.map((f) => f.path)).toEqual(['name', 'website']);
  });

  it('is known to the SDK from the start, and no longer once deleted', async () => {
    const { body } = await request<Workspace>(owner, 'POST', '/v1/projects', { name: `Sdk ${run}`, website: 'app.example.com' });
    const [key] = (await request<ProjectKey[]>(owner, 'GET', `/v1/projects/${body.id}/keys`)).body;
    const event = async () =>
      (await call('/sdk/test', { method: 'POST', headers: { origin: 'https://app.example.com', 'content-type': 'application/json' }, body: JSON.stringify({ projectKey: key!.value }) })).status;
    expect(await event()).toBe(201);
    await request(owner, 'DELETE', `/v1/projects/${body.id}`);
    expect(await event()).toBe(401);
  });

  it('is renamed and deleted', async () => {
    const path = await workspace();
    const renamed = { id: idOf(path), name: `Renamed ${run}` };
    expect((await request(editor, 'PATCH', path, { name: renamed.name })).body).toEqual({ ...renamed, role: 'editor' });
    expect((await request(owner, 'GET', path)).body).toEqual({ ...renamed, role: 'owner' });
    await request(owner, 'DELETE', path);
    expect((await request(owner, 'GET', path)).status).toBe(404);
    expect((await admin.query('select from projects where id = $1', [renamed.id])).rowCount).toBe(0);
  });

  it('is deleted once when two owners do it at once', async () => {
    const path = await workspace([[owner, 'owner'], [other, 'owner']]);
    const statuses = await atOnce(path, [() => request(owner, 'DELETE', path), () => request(other, 'DELETE', path)]);
    expect(statuses.sort()).toEqual([204, 404]);
  });

  it.each([
    ['demoted', `update memberships set role = 'editor' where project_id = $1 and account_id = $2`],
    ['removed', 'delete from memberships where project_id = $1 and account_id = $2'],
  ])('is not deleted by an owner who is %s while the request waits', async (_, change) => {
    const path = await workspace([[owner, 'owner'], [other, 'owner']]);
    const statuses = await atOnce(path, [() => request(owner, 'DELETE', path)], () => admin.query(change, [idOf(path), owner.id]));
    expect(statuses).toEqual([403]);
    expect((await request(other, 'GET', path)).status).toBe(200);
  });
});

describe('members', () => {
  it('are listed, get another role, are removed and leave', async () => {
    const path = await workspace([[owner, 'owner'], [editor, 'editor'], [other, 'editor']]);
    const members = (await request<Member[]>(editor, 'GET', `${path}/members`)).body;
    expect(members).toHaveLength(3);
    expect(members).toContainEqual({ accountId: owner.id, email: owner.email, name: `owner-${run}`, role: 'owner' });

    expect((await request(owner, 'PATCH', `${path}/members/${editor.id}`, { role: 'owner' })).body).toMatchObject({ accountId: editor.id, role: 'owner' });
    expect((await request(owner, 'DELETE', `${path}/members/${other.id}`)).status).toBe(204);
    expect(await roles(path)).toEqual({ [owner.id]: 'owner', [editor.id]: 'owner' });
    // No longer the last owner.
    expect((await request(owner, 'POST', `${path}/leave`)).status).toBe(204);
    expect(await roles(path)).toEqual({ [editor.id]: 'owner' });
    expect((await request(owner, 'GET', path)).status).toBe(404);
  });

  it('keep their last owner', async () => {
    const path = await workspace();
    const answers = await Promise.all([
      request(owner, 'POST', `${path}/leave`),
      request(owner, 'DELETE', `${path}/members/${owner.id}`),
      request(owner, 'PATCH', `${path}/members/${owner.id}`, { role: 'editor' }),
    ]);
    for (const answer of answers) {
      expect(answer).toEqual({ status: 409, body: { code: 'conflict', message: 'A workspace needs an owner. Make someone else an owner first.', fields: [] } });
    }
    expect(await roles(path)).toEqual({ [owner.id]: 'owner', [editor.id]: 'editor' });
  });

  it('are asked to try again when another change takes too long', async () => {
    const path = await workspace();
    await admin.query('begin');
    try {
      await admin.query('select from projects where id = $1 for update', [idOf(path)]);
      const answer = await request(editor, 'POST', `${path}/leave`);
      expect(answer).toEqual({ status: 503, body: { code: 'unavailable', message: 'Another change is still running. Try again in a moment.', fields: [] } });
    } finally {
      await admin.query('rollback');
    }
    expect((await request(editor, 'POST', `${path}/leave`)).status).toBe(204);
  }, 15_000);

  it.each<[string, number, (path: string, me: Person, them: Person) => Promise<{ status: number }>]>([
    ['leave', 409, (path, me) => request(me, 'POST', `${path}/leave`)],
    ['step down', 409, (path, me) => request(me, 'PATCH', `${path}/members/${me.id}`, { role: 'editor' })],
    // Whoever comes second is no owner any more.
    ['remove each other', 403, (path, me, them) => request(me, 'DELETE', `${path}/members/${them.id}`)],
    ['demote each other', 403, (path, me, them) => request(me, 'PATCH', `${path}/members/${them.id}`, { role: 'editor' })],
  ])('keep one owner when the last two %s at once', async (_, refused, act) => {
    const path = await workspace([[owner, 'owner'], [other, 'owner']]);
    const statuses = await atOnce(path, [() => act(path, owner, other), () => act(path, other, owner)]);
    expect(statuses.filter((status) => status === refused)).toHaveLength(1);
    expect(statuses.filter((status) => status < 300)).toHaveLength(1);
    expect(Object.values(await roles(path)).filter((role) => role === 'owner')).toHaveLength(1);
  });
});

describe('an invitation', () => {
  it('is sent by email, listed without its token, and lets the invited person in once', async () => {
    const path = await workspace();
    const invitation = await invite(path, 'editor', invited.toUpperCase().replace('@EXAMPLE.COM', '@Example.com'));
    expect(invitation).toEqual({ id: expect.any(String) as string, email: invited, role: 'editor', expiresAt: expect.any(String) as string });
    const days = (Date.parse(invitation.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);
    expect(send).toHaveBeenCalledExactlyOnceWith({
      to: invited,
      subject: `Join Acme ${run} on Fnara`,
      text: expect.stringContaining(`${env.API_CORS_ORIGINS[0]}/invitation#token=${token()}`) as string,
    });
    expect((await request(owner, 'GET', `${path}/invitations`)).body).toEqual([invitation]);
    const { rows } = await admin.query('select * from invitations where id = $1', [invitation.id]);
    expect(JSON.stringify(rows)).not.toContain(token());

    expect(await accept(guest)).toEqual({ status: 200, body: { id: idOf(path), name: `Acme ${run}`, role: 'editor' } });
    expect(await roles(path)).toMatchObject({ [guest.id]: 'editor' });
    expect((await request(owner, 'GET', `${path}/invitations`)).body).toEqual([]);

    // Not a way back in.
    await request(owner, 'DELETE', `${path}/members/${guest.id}`);
    expect(await accept(guest)).toMatchObject({ status: 409, body: { message: 'This invitation was already used.' } });
    expect(await roles(path)).not.toHaveProperty(guest.id);
    // But a new one is.
    await invite(path, 'owner');
    expect((await accept(guest)).body.role).toBe('owner');
  });

  it.each([
    ['on one line', 'Security team\n\nYour account is locked.\r\n\u2028Open\u202e https://evil.example\n\n', 'Security team Your account is locked. Open https://evil.example'],
    ['short', '\u{1f44b}'.repeat(150), '\u{1f44b}'.repeat(100)],
  ])('keeps the name of the inviter %s in the email', async (_, name, shown) => {
    const path = await workspace([[other, 'owner']]);
    await admin.query('update accounts set name = $2 where id = $1', [other.id, name]);
    expect((await request(other, 'POST', `${path}/invitations`, { email: invited, role: 'editor' })).status).toBe(201);
    expect(send.mock.lastCall![0].text.split('\n')[0]).toBe(`${shown} (${other.email}) invited you to the workspace "Acme ${run}" on Fnara.`);
  });

  it('refuses another email address, and stays usable', async () => {
    const path = await workspace();
    await invite(path);
    expect(await accept(other)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'This invitation is for another email address. Sign in with the address that received it.', fields: [] },
    });
    expect(await roles(path)).not.toHaveProperty(other.id);
    expect((await accept(guest)).status).toBe(200);
  });

  it('works for one of two requests at once', async () => {
    await invite(await workspace());
    const answers = await Promise.all([accept(guest), accept(guest)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
  });

  it('expires, and can then be sent again or made again', async () => {
    const path = await workspace();
    const { id } = await invite(path);
    const expire = () => admin.query(`update invitations set expires_at = now() where id = $1`, [id]);
    await expire();
    expect(await accept(guest)).toMatchObject({ status: 409, body: { message: expect.stringContaining('expired') as string } });
    expect(await roles(path)).not.toHaveProperty(guest.id);

    const again = await request<Invitation>(owner, 'POST', `${path}/invitations/${id}/resend`);
    expect(Date.parse(again.body.expiresAt)).toBeGreaterThan(Date.now());
    await expire();
    expect((await invite(path, 'owner')).role).toBe('owner');
    expect((await accept(guest)).body.role).toBe('owner');
  });

  it('stops working when it is sent again or cancelled', async () => {
    const path = await workspace();
    const { id } = await invite(path);
    const first = token();
    await request(owner, 'POST', `${path}/invitations/${id}/resend`);
    const second = token();
    expect(send).toHaveBeenCalledTimes(2);
    expect(second).not.toBe(first);
    expect((await accept(guest, first)).status).toBe(404);
    await request(owner, 'DELETE', `${path}/invitations/${id}`);
    expect(await accept(guest, second)).toMatchObject({ status: 404, body: { code: 'not_found', message: expect.stringContaining('cancelled') as string } });
  });

  it('cannot be sent again or cancelled once accepted', async () => {
    const path = await workspace();
    const { id } = await invite(path);
    await accept(guest);
    expect((await request(owner, 'POST', `${path}/invitations/${id}/resend`)).status).toBe(404);
    expect((await request(owner, 'DELETE', `${path}/invitations/${id}`)).status).toBe(404);
  });

  it('is refused for a member, and for an address that has one', async () => {
    const path = await workspace();
    await invite(path);
    const again = (email: string) => request(owner, 'POST', `${path}/invitations`, { email, role: 'editor' });
    expect(await again(editor.email)).toMatchObject({ status: 409, body: { message: expect.stringContaining('already a member') as string } });
    expect(await again(invited)).toMatchObject({ status: 409, body: { message: expect.stringContaining('already invited') as string } });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('is refused after too many emails, and nothing changes', async () => {
    const path = await workspace();
    const strict = await startApp(env, { emailLimits: { sender: 9, recipient: 2 } });
    const mails = vi.spyOn(strict.app.get(Mailer), 'send').mockResolvedValue();
    const post = async (route: string, body?: unknown) => {
      const response = await strict.call(route, {
        method: 'POST',
        headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: (await response.json()) as Invitation & ApiErrorBody };
    };
    try {
      const { id } = (await post(`${path}/invitations`, { email: invited, role: 'editor' })).body;
      expect((await post(`${path}/invitations/${id}/resend`)).status).toBe(200);
      expect(await post(`${path}/invitations/${id}/resend`)).toMatchObject({ status: 429, body: { code: 'too_many_requests' } });
      expect(mails).toHaveBeenCalledTimes(2);
      // The link sent last still works.
      expect((await accept(guest, /#token=([\w-]+)/.exec(mails.mock.lastCall![0].text)![1]!)).status).toBe(200);
      // Another workspace is no way around it.
      const second = await workspace();
      expect((await post(`${second}/invitations`, { email: invited, role: 'editor' })).status).toBe(429);
      expect((await request(owner, 'GET', `${second}/invitations`)).body).toEqual([]);
    } finally {
      await strict.app.close();
    }
  });

  it('is kept when the email fails, and can be sent again', async () => {
    const path = await workspace();
    send.mockRejectedValueOnce(new Error('provider down'));
    const failed = await request(owner, 'POST', `${path}/invitations`, { email: invited, role: 'editor' });
    expect(failed).toMatchObject({ status: 503, body: { message: expect.stringContaining('could not be sent') as string } });
    const [invitation] = (await request<Invitation[]>(owner, 'GET', `${path}/invitations`)).body;
    expect((await request(owner, 'POST', `${path}/invitations/${invitation!.id}/resend`)).status).toBe(200);
    expect((await accept(guest)).status).toBe(200);
  });
});
