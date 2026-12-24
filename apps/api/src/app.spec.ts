import { ConflictException, Controller, Get, HttpException, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ApiErrorBody } from '@fnara/contracts';
import { SignJWT } from 'jose';
import { DatabaseError } from 'pg';
import { Public } from './access/access.js';
import type { Queryable } from './database.js';
import { loadEnv } from './env.js';
import { MisnamedController, ProjectController } from './testing/project.controller.js';
import { captureLogs, startApp, withToken } from './testing/test-app.js';

// The whole application, with a database that knows one owner. `*.int-spec.ts` uses the real one.
const ME = '00000000-0000-0000-0000-0000000000d1';
const MINE = '00000000-0000-0000-0000-000000000001';
const SECRET = 'a-shared-secret-with-at-least-32-characters';
const env = loadEnv({ API_DATABASE_URL: 'postgres://fnara_api@127.0.0.1:1/x', SUPABASE_URL: 'http://auth.test', SUPABASE_JWT_SECRET: SECRET });

const database: Queryable = {
  query: async <Row>(text: string, values?: unknown[]) =>
    (text.includes('accounts') ? [{ id: ME, email: 'me@example.com', name: 'Me' }] : values?.[0] === MINE ? [{ role: 'editor' }] : []) as Row[],
};

@Public()
@Controller()
class TroubleController {
  @Get('trouble')
  trouble() {
    throw Object.assign(new DatabaseError('invalid input syntax for type uuid: "secret-value"', 1, 'error'), { code: '22P02', detail: 'secret-detail' });
  }

  @Get('conflict')
  conflict() {
    throw new ConflictException('secret-detail');
  }

  @Get('busy')
  busy() {
    throw new HttpException('secret-detail', 429);
  }

  @Post('sdk/events')
  events() {
    return {};
  }
}

let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let token: string;
let logs: ReturnType<typeof captureLogs>;

beforeAll(async () => {
  logs = captureLogs();
  token = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer('http://auth.test/auth/v1')
    .setAudience('authenticated')
    .setSubject(ME)
    .setExpirationTime('1m')
    .sign(new TextEncoder().encode(SECRET));
  ({ app, call } = await startApp(env, {
    controllers: [ProjectController, MisnamedController, TroubleController],
    database,
    mayCallSdk: (origin) => origin === 'https://customer.example.com',
  }));
});
afterAll(async () => {
  await app.close();
  logs.stop();
});

const send = (body: string): RequestInit => ({
  method: 'POST',
  body,
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
});
async function expectError(response: Response, status: number, code: string) {
  const body = (await response.json()) as ApiErrorBody;
  expect({ status: response.status, code: body.code }).toEqual({ status, code });
  expect(Object.keys(body)).toEqual(['code', 'message', 'fields']);
  return body;
}

describe('sign-in', () => {
  it('is needed unless a route is public', async () => {
    expect((await call('/health')).status).toBe(200);
    await expectError(await call('/v1/me'), 401, 'unauthorized');
    expect(await (await call('/v1/me', withToken(token))).json()).toEqual({ id: ME, email: 'me@example.com', name: 'Me' });
  });

  it('is needed on a route with a project, even one marked public', async () => {
    await expectError(await call(`/v1/projects/${MINE}/public`), 401, 'unauthorized');
  });

  it('fails a project route that names its parameter differently', async () => {
    for (const path of [`/v1/projects/${MINE}/misnamed`, `/v2/projects/${MINE}`, '/v2/projects', `/v3/projects/p-${MINE}`, `/v4/projects/${MINE}`]) {
      await expectError(await call(path, withToken(token)), 500, 'internal');
    }
  });
});

describe('errors', () => {
  it('have one shape for an unknown route, broken JSON and a large body', async () => {
    await expectError(await call('/nowhere?token=secret-query'), 404, 'not_found');
    await expectError(await call(`/v1/projects/${MINE}/guides`, send('{"name": secret-body')), 400, 'bad_request');
    await expectError(await call(`/v1/projects/${MINE}/guides`, send(JSON.stringify({ name: 'x'.repeat(200_000) }))), 413, 'too_large');
    await expectError(await call('/v1/projects/%zz'), 400, 'bad_request');
    await expectError(await call('/conflict'), 409, 'conflict');
    await expectError(await call('/busy'), 429, 'too_many_requests');
  });

  it('name the fields that are wrong', async () => {
    const body = await expectError(await call(`/v1/projects/${MINE}/guides`, send('{"steps":[{"title":"ok"},{"title":5}]}')), 400, 'invalid_input');
    expect(body.fields).toEqual([
      { path: 'name', message: 'This is required' },
      { path: 'steps.1.title', message: expect.stringContaining('expected string') as string },
    ]);
    const query = await expectError(await call(`/v1/projects/${MINE}/guides?page=x`, withToken(token)), 400, 'invalid_input');
    expect(query.fields.map((f) => f.path)).toEqual(['page']);
    const param = await expectError(await call(`/v1/projects/${MINE}/guides/x`, withToken(token)), 400, 'invalid_input');
    expect(param.fields.map((f) => f.path)).toEqual(['guideId']);
    const nothing = await expectError(await call(`/v1/projects/${MINE}/guides`, { method: 'POST', ...withToken(token) }), 400, 'invalid_input');
    expect(nothing.fields).toEqual([{ path: '', message: 'This is required' }]);
  });

  it('refuse a body that has no schema', async () => {
    await expectError(await call(`/v1/projects/${MINE}/unchecked`, send('{}')), 500, 'internal');
  });

  it('say nothing about the inside', async () => {
    const response = await call('/trouble');
    expect(JSON.stringify(await expectError(response, 500, 'internal'))).not.toMatch(/uuid|secret|database/);
  });
});

describe('request id', () => {
  it('is made here, or taken when well formed', async () => {
    const id = async (given?: string) => (await call('/health', given ? { headers: { 'x-request-id': given } } : {})).headers.get('x-request-id');
    expect(await id()).toMatch(/^[0-9a-f-]{36}$/);
    expect(await id('from-the-dashboard')).toBe('from-the-dashboard');
    expect(await id('bad id "}')).toMatch(/^[0-9a-f-]{36}$/);
    expect(await id('x'.repeat(65))).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('is on every line of the request, and no line holds a secret', async () => {
    await call('/trouble?token=secret-query', { headers: { 'x-request-id': 'trouble-1', authorization: 'Bearer secret-header' } });
    await call(`/v1/projects/${MINE}/guides?token=secret-query`, { ...send('{"name":"secret-body"}'), headers: { ...send('').headers, 'x-request-id': 'guides-01' } });
    await vi.waitFor(() => expect(logs.records().some((r) => r.requestId === 'guides-01')).toBe(true));

    expect(logs.records().filter((r) => r.requestId === 'trouble-1')).toMatchObject([
      { level: 'error', message: 'The database refused a value', error: { code: '22P02' } },
      { level: 'log', method: 'GET', route: '/trouble', status: 500 },
    ]);
    expect(logs.records().filter((r) => r.requestId === 'guides-01')).toMatchObject([
      { method: 'POST', route: '/v1/projects/:projectId/guides', status: 400, accountId: ME, projectId: MINE },
    ]);
    expect(logs.text()).not.toMatch(/secret-|me@example\.com/);
    expect(logs.text()).not.toContain(token);
  });
});

describe('a refused sign-in', () => {
  it('leaves its reason in the log, and nothing of the token', async () => {
    const other = await new SignJWT({ iss: 'https://secret-issuer.example.com', aud: 'authenticated', sub: ME, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 60 })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new TextEncoder().encode(SECRET));
    await call('/v1/me', { headers: { ...withToken(other).headers, 'x-request-id': 'refused-1' } });
    await call('/v1/me', { headers: { 'x-request-id': 'refused-2' } });
    const reasons = logs.records().filter((r) => r.message === 'Not signed in' && String(r.requestId).startsWith('refused-'));
    expect(reasons).toMatchObject([{ reason: 'ERR_JWT_CLAIM_VALIDATION_FAILED iss' }, { reason: 'no_token' }]);
    expect(logs.text()).not.toContain('secret-issuer');
    expect(logs.text()).not.toContain(other);
  });
});

describe('CORS', () => {
  const allowed = async (path: string, origin: string) => {
    const headers = { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' };
    const preflight = (await call(path, { method: 'OPTIONS', headers })).headers.get('access-control-allow-origin');
    const answer = (await call(path, { headers: { origin } })).headers.get('access-control-allow-origin');
    expect(answer).toBe(preflight);
    return answer;
  };
  const DASHBOARD = 'http://localhost:4200';
  const CUSTOMER = 'https://customer.example.com';

  it('lets the dashboard call /v1, and only the dashboard', async () => {
    expect(await allowed('/v1/me', DASHBOARD)).toBe(DASHBOARD);
    expect(await allowed('/V1/me', DASHBOARD)).toBe(DASHBOARD);
    expect(await allowed('/v1/me', CUSTOMER)).toBeNull();
    expect(await allowed('/v1/me', 'null')).toBeNull();
  });

  it('lets allowed websites call /sdk, and only them', async () => {
    expect(await allowed('/sdk/events', CUSTOMER)).toBe(CUSTOMER);
    expect(await allowed('/SDK/events', CUSTOMER)).toBe(CUSTOMER);
    expect(await allowed('/sdk/events', DASHBOARD)).toBeNull();
  });

  it('lets the page read the request id', async () => {
    const response = await call('/v1/me', { headers: { origin: DASHBOARD } });
    expect(response.headers.get('access-control-expose-headers')).toBe('X-Request-Id');
  });

  it('lets the dashboard read why a body was refused', async () => {
    for (const [body, status] of [['{"name": broken', 400], [JSON.stringify({ name: 'x'.repeat(200_000) }), 413]] as const) {
      const request = send(body);
      const response = await call(`/v1/projects/${MINE}/guides`, { ...request, headers: { ...request.headers, origin: DASHBOARD } });
      expect({ status: response.status, origin: response.headers.get('access-control-allow-origin') }).toEqual({ status, origin: DASHBOARD });
    }
  });

  it('lets no website call the rest', async () => {
    for (const path of ['/health', '/v1x', '/sdkx']) expect(await allowed(path, DASHBOARD)).toBeNull();
  });

  it('lets no website call /sdk until a check is given', async () => {
    const plain = await startApp(env, { database, controllers: [TroubleController] });
    const response = await plain.call('/sdk/events', { method: 'POST', headers: { origin: CUSTOMER } });
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    await plain.app.close();
  });
});

describe('without a database', () => {
  it('starts, answers /health, and says that the rest is unavailable', async () => {
    const lonely = await startApp(env);
    expect((await lonely.call('/health')).status).toBe(200);
    await expectError(await lonely.call('/v1/me', withToken(token)), 503, 'unavailable');
    await lonely.app.close();
  });
});

describe('without the key to storage', () => {
  it('starts, warns, and says that pictures are unavailable', async () => {
    expect(logs.text()).toContain('SUPABASE_SERVICE_ROLE_KEY is not set');
    await expectError(await call(`/v1/projects/${MINE}/assets`, send('{"type":"image/png","size":10}')), 503, 'unavailable');
    await expectError(await call(`/v1/projects/${MINE}/assets`, send('{"type":"image/png","size":0}')), 400, 'invalid_input');
  });
});
