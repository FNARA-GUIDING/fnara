import { decodeJwt } from 'jose';
import { Client } from 'pg';
import { loadEnv } from '../env.js';

// For `*.int-spec.ts`: the local stack (`pnpm dev:db`), with people who really sign up.
const env = loadEnv();

// Variables of the shell win over docker/dev/dev.env.
if (![process.env.DATABASE_URL, env.API_DATABASE_URL, env.SUPABASE_URL].every((url) => new URL(url!).hostname === '127.0.0.1')) {
  throw new Error('These tests write to the database: they run only against the local stack');
}

/** Different in every test file. Names and emails that hold it are ours to delete. */
export const run = crypto.randomUUID();

/** Signs in as the owner of the tables. */
export const admin = new Client({ connectionString: process.env.DATABASE_URL });

export async function signUp(name: string) {
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_ANON_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${name}-${run}@example.com`, password: crypto.randomUUID() }),
  });
  const { access_token: token } = (await response.json()) as { access_token?: string };
  if (!token) throw new Error(`Sign-up failed: ${response.status}. Is the local stack running (pnpm dev:db)?`);
  return { id: decodeJwt(token).sub!, token };
}

export const removePeople = () => admin.query('delete from auth.users where email like $1', [`%${run}@example.com`]);
