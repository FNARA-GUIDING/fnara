import { tmpdir } from 'node:os';
import { loadEnv } from './env.js';

const VALID = { API_DATABASE_URL: 'postgres://fnara_api:x@db:5432/postgres', SUPABASE_URL: 'https://auth.example.com/' };

describe('loadEnv', () => {
  it('applies defaults, and takes an empty value as unset', () => {
    const env = loadEnv({ ...VALID, API_PORT: '', SUPABASE_JWT_SECRET: '' });
    expect(env).toMatchObject({ API_PORT: 3000, API_CORS_ORIGINS: ['http://localhost:4200'], SUPABASE_URL: 'https://auth.example.com' });
    expect(env.SUPABASE_JWT_SECRET).toBeUndefined();
  });

  it('reads the secrets key as 32 bytes', () => {
    expect(loadEnv({ ...VALID, API_SECRETS_KEY: Buffer.alloc(32, 7).toString('base64') }).API_SECRETS_KEY).toEqual(Buffer.alloc(32, 7));
  });

  it('reads a list of origins', () => {
    expect(loadEnv({ ...VALID, API_CORS_ORIGINS: 'https://a.example.com, https://b.example.com' }).API_CORS_ORIGINS).toEqual([
      'https://a.example.com',
      'https://b.example.com',
    ]);
  });

  it.each([
    ['a bad port', { API_PORT: 'abc' }],
    ['port 0', { API_PORT: '0' }],
    ['a port that is too high', { API_PORT: '65536' }],
    ['no database', { API_DATABASE_URL: undefined }],
    ['the administrator', { API_DATABASE_URL: 'postgres://postgres:x@db/postgres' }],
    ['the administrator through the pooler', { API_DATABASE_URL: 'postgres://postgres.abc:x@db/postgres' }],
    ['the administrator, written in another way', { API_DATABASE_URL: 'postgres://%70ostgres:x@db/postgres' }],
    ['the administrator in the query', { API_DATABASE_URL: 'postgres://fnara_api:x@db/postgres?user=postgres' }],
    ["Supabase's own administrator", { API_DATABASE_URL: 'postgres://supabase_admin:x@db/postgres' }],
    ['another kind of address', { API_DATABASE_URL: 'https://fnara_api:x@db/postgres' }],
    ['a short secret', { SUPABASE_JWT_SECRET: 'short' }],
    ['an unknown way to send email', { API_EMAIL: 'smtp' }],
    ['no origin', { API_CORS_ORIGINS: ',' }],
    ['a secrets key that is too short', { API_SECRETS_KEY: Buffer.alloc(16).toString('base64') }],
    ['a negative number of proxies', { API_PROXY_HOPS: '-1' }],
    ['any origin', { API_CORS_ORIGINS: '*' }],
    ['an origin with a slash', { API_CORS_ORIGINS: 'https://a.example.com/' }],
  ])('refuses %s, without printing the password', (_, change) => {
    const load = () => loadEnv({ ...VALID, ...change });
    expect(load).toThrow(/Invalid environment/);
    expect(load).not.toThrow(/:x@/);
  });

  // "12" can be read as a port, which leaves a valid address without a user.
  it.each(['se#cret', 'se/cret', 'se?cret', '12#cret', '12/cret', '12?cret', '%ffcret'])('explains a password like %j, without printing it', (password) => {
    let message = '';
    try {
      loadEnv({ ...VALID, API_DATABASE_URL: `postgres://fnara_api:${password}@db:5432/postgres` });
    } catch (error) {
      message = String(error);
    }
    expect(message).toMatch(/^Error: Invalid environment:[^]*write # as %23[^]*API_DATABASE_URL/);
    expect(message).not.toContain('cret');
  });

  it('accepts a password with escaped characters', () => {
    expect(() => loadEnv({ ...VALID, API_DATABASE_URL: 'postgres://fnara_api:%23%2F%3F%40@db/postgres' })).not.toThrow();
  });

  it('names a certificate file that it cannot read', () => {
    const load = (file: string) => () => loadEnv({ ...VALID, API_DATABASE_URL: `${VALID.API_DATABASE_URL}?sslmode=verify-full&sslrootcert=${file}` });
    expect(load('/missing/ca.crt')).toThrow(/Invalid environment[^]*certificate file \/missing\/ca\.crt \(ENOENT\)/);
    expect(load(tmpdir())).toThrow(/Invalid environment[^]*certificate file/);
  });
});
