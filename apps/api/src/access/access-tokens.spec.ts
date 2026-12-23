import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type CryptoKey, exportJWK, generateKeyPair, type JWTPayload, SignJWT, UnsecuredJWT } from 'jose';
import { loadEnv } from '../env.js';
import { AccessTokens } from './access-tokens.js';

const ACCOUNT = '00000000-0000-0000-0000-0000000000d1';
const SECRET = 'a-shared-secret-with-at-least-32-characters';

let server: Server;
let base: string;
let keys: { keys: object[] } | undefined;
let requests = 0;
let pair: { publicKey: CryptoKey; privateKey: CryptoKey };

beforeAll(async () => {
  pair = await generateKeyPair('ES256', { extractable: true });
  keys = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'one', alg: 'ES256' }] };
  server = createServer((request, response) => {
    requests++;
    response.statusCode = keys && request.url === '/auth/v1/.well-known/jwks.json' ? 200 : 500;
    response.end(JSON.stringify(keys ?? {}));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const tokens = (secret?: string, url = base) =>
  new AccessTokens(loadEnv({ API_DATABASE_URL: 'postgres://fnara_api@db/x', SUPABASE_URL: url, SUPABASE_JWT_SECRET: secret }));

const payload = (change: JWTPayload = {}): JWTPayload => ({
  iss: `${base}/auth/v1`,
  aud: 'authenticated',
  sub: ACCOUNT,
  role: 'authenticated',
  is_anonymous: false,
  exp: Math.floor(Date.now() / 1000) + 60,
  ...change,
});
const shared = (change?: JWTPayload, secret = SECRET, alg = 'HS256') => new SignJWT(payload(change)).setProtectedHeader({ alg }).sign(new TextEncoder().encode(secret));
const signed = (kid = 'one') => new SignJWT(payload()).setProtectedHeader({ alg: 'ES256', kid }).sign(pair.privateKey);

describe('with a shared secret', () => {
  it('returns the account id', async () => {
    await expect(tokens(SECRET).verify(await shared())).resolves.toBe(ACCOUNT);
  });

  it.each<[string, string, () => string | Promise<string>]>([
    ['another secret', 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED', () => shared({}, 'another-secret-with-at-least-32-characters')],
    ['an expired token', 'ERR_JWT_EXPIRED exp', () => shared({ exp: Math.floor(Date.now() / 1000) - 1 })],
    ['no expiry', 'ERR_JWT_CLAIM_VALIDATION_FAILED exp', () => shared({ exp: undefined })],
    ['no account', 'ERR_JWT_CLAIM_VALIDATION_FAILED sub', () => shared({ sub: undefined })],
    ['an account id that is no id', 'account_id', () => shared({ sub: 'me' })],
    ['another audience', 'ERR_JWT_CLAIM_VALIDATION_FAILED aud', () => shared({ aud: 'other' })],
    ['another issuer', 'ERR_JWT_CLAIM_VALIDATION_FAILED iss', () => shared({ iss: 'https://evil.example.com/auth/v1' })],
    ['no issuer', 'ERR_JWT_CLAIM_VALIDATION_FAILED iss', () => shared({ iss: undefined })],
    ['the service role', 'role', () => shared({ role: 'service_role' })],
    ['an anonymous user', 'anonymous', () => shared({ is_anonymous: true })],
    ['no signature', 'ERR_JOSE_ALG_NOT_ALLOWED', () => new UnsecuredJWT(payload()).encode()],
    ['another algorithm', 'ERR_JOSE_ALG_NOT_ALLOWED', () => shared({}, SECRET, 'HS512')],
    ['a public-key signature', 'ERR_JOSE_ALG_NOT_ALLOWED', () => signed()],
    ['something else', 'ERR_JWS_INVALID', () => 'nonsense'],
  ])('refuses %s, and says why in the log: %s', async (_, cause, token) => {
    await expect(tokens(SECRET).verify(await token())).rejects.toMatchObject({ status: 401, code: 'unauthorized', cause });
  });
});

describe('with public keys', () => {
  it('returns the account id, and gets the keys once', async () => {
    const reader = tokens();
    requests = 0;
    await reader.verify(await signed());
    await expect(reader.verify(await signed())).resolves.toBe(ACCOUNT);
    expect(requests).toBe(1);
  });

  it('refuses a key it does not know', async () => {
    await expect(tokens().verify(await signed('two'))).rejects.toMatchObject({ status: 401 });
  });

  it('refuses a token signed with the public key as a shared secret', async () => {
    await expect(tokens().verify(await shared({}, JSON.stringify(keys)))).rejects.toMatchObject({ status: 401 });
  });

  it('says that the service is unavailable when it cannot get the keys', async () => {
    const saved = keys;
    keys = undefined;
    await expect(tokens().verify(await signed())).rejects.toMatchObject({ status: 503 });
    keys = saved;
    // Nothing listens on port 1. The issuer does not matter: the keys come first.
    await expect(tokens(undefined, 'http://127.0.0.1:1').verify(await signed())).rejects.toMatchObject({ status: 503 });
  });
});
