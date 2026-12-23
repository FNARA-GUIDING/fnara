import { decodeJwt } from 'jose';
<<<<<<< HEAD
import { Client } from 'pg';
import { loadEnv } from '../env.js';

/** For `*.int-spec.ts`: the local stack (`pnpm dev:db`), with people who really sign up. */
export const env = loadEnv();

// Variables of the shell win over docker/dev/dev.env.
if (![process.env.DATABASE_URL, env.API_DATABASE_URL, env.SUPABASE_URL].every((url) => new URL(url!).hostname === '127.0.0.1')) {
  throw new Error('These tests write to the database: they run only against the local stack');
}

export interface Person {
  id: string;
  email: string;
  token: string;
}

export const connectAsAdmin = async () => {
  const admin = new Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  return admin;
};

export async function signUp(name: string): Promise<Person> {
  const email = `${name}@example.com`;
=======
import type { Env } from '../env.js';

/** Variables of the shell win over docker/dev/dev.env, so this makes sure that nothing else is written to. */
export function onlyLocal(env: Env): void {
  if (![process.env.DATABASE_URL, env.API_DATABASE_URL, env.SUPABASE_URL].every((url) => new URL(url!).hostname === '127.0.0.1')) {
    throw new Error('These tests write to the database: they run only against the local stack');
  }
}

/** Someone who really signs up. */
export async function signUp(env: Env, email: string): Promise<{ id: string; token: string }> {
>>>>>>> origin/dev
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_ANON_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: crypto.randomUUID() }),
  });
  const { access_token: token } = (await response.json()) as { access_token?: string };
  if (!token) throw new Error(`Sign-up failed: ${response.status}. Is the local stack running (pnpm dev:db)?`);
<<<<<<< HEAD
  return { id: decodeJwt(token).sub!, email, token };
=======
  return { id: decodeJwt(token).sub!, token };
>>>>>>> origin/dev
}
