import { TestBed } from '@angular/core/testing';
import { afterEach, vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import { Api } from './api';
import { ApiFailure } from './api-failure';

describe('Api', () => {
  const auth = { accessToken: vi.fn(async (): Promise<string | null> => 'token'), signOut: vi.fn(async () => {}) };
  const answer = (status: number, body?: unknown) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status })));
  const failure = async (call: Promise<unknown>) => {
    const error = await call.then(() => undefined, (e: unknown) => e);
    expect(error).toBeInstanceOf(ApiFailure);
    return error as ApiFailure;
  };
  let api: Api;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: auth }] });
    api = TestBed.inject(Api);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends the sign-in, the query and the body', async () => {
    answer(200, { ok: true });
    expect(await api.get('/v1/x', { query: { text: 'a&b', page: undefined } })).toEqual({ ok: true });
    await api.post('/v1/x', { a: 1 });
    const [get, post] = vi.mocked(fetch).mock.calls;
    expect(get![0]).toBe('http://localhost:3000/v1/x?text=a%26b');
    expect(get![1]!.headers).toEqual({ authorization: 'Bearer token' });
    expect(post![1]).toMatchObject({ method: 'POST', body: '{"a":1}', headers: { 'content-type': 'application/json' } });
  });

  it('takes an answer without a body', async () => {
    answer(204);
    expect(await api.delete('/v1/x')).toBeUndefined();
  });

  it('passes on how long to wait, when the answer says it', async () => {
    const body = JSON.stringify({ code: 'too_many_requests', message: 'Wait.', fields: [], requestId: 'r' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 429, headers: { 'retry-after': '30' } })));
    expect((await failure(api.get('/v1/x'))).retryAfter).toBe(30);
    answer(429, body);
    expect((await failure(api.get('/v1/x'))).retryAfter).toBeUndefined();
  });

  it('passes on what the API says', async () => {
    const fields = [{ path: 'name', message: 'Too long' }];
    answer(400, { code: 'invalid_request', message: 'Check the name.', fields, requestId: 'r' });
    expect(await failure(api.get('/v1/x'))).toMatchObject({ code: 'invalid_request', message: 'Check the name.', fields });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('says that the server cannot be reached when the answer is not from it', async () => {
    answer(502, '<html>Bad gateway</html>');
    expect((await failure(api.get('/v1/x'))).code).toBe('unreachable');
    auth.accessToken.mockResolvedValueOnce(null);
    expect((await failure(api.get('/v1/x'))).code).toBe('unreachable');
  });

  it('gives up after the time it is given, and says that the server cannot be reached', async () => {
    const hang = (_: unknown, { signal }: RequestInit) => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason)));
    vi.stubGlobal('fetch', vi.fn(hang));
    expect((await failure(api.put('/v1/x', {}, { timeout: 5 }))).code).toBe('unreachable');
    expect((await failure(api.patch('/v1/x', {}, { timeout: 5 }))).code).toBe('unreachable');
    expect((await failure(api.get('/v1/x', { timeout: 5 }))).code).toBe('unreachable');
  });

  it('counts a sign-in that cannot be renewed in time', async () => {
    answer(200, {});
    auth.accessToken.mockReturnValueOnce(new Promise(() => undefined));
    expect((await failure(api.put('/v1/x', {}, { timeout: 5 }))).code).toBe('unreachable');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('signs out, to come back, when the sign-in is not accepted', async () => {
    answer(401, { code: 'unauthorized', message: 'Sign in.', fields: [], requestId: 'r' });
    await failure(api.get('/v1/x'));
    expect(auth.signOut).toHaveBeenCalledWith({ comeBack: true });
  });
});
