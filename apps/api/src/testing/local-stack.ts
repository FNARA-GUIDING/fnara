import { decodeJwt } from 'jose';
import type { Client } from 'pg';
import type { Env } from '../env.js';

/** Variables of the shell win over docker/dev/dev.env, so this makes sure that nothing else is written to. */
export function onlyLocal(env: Env): void {
  if (![process.env.DATABASE_URL, env.API_DATABASE_URL, env.SUPABASE_URL].every((url) => new URL(url!).hostname === '127.0.0.1')) {
    throw new Error('These tests write to the database: they run only against the local stack');
  }
}

/** Someone who really signs up. */
export async function signUp(env: Env, email: string): Promise<{ id: string; token: string }> {
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_ANON_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: crypto.randomUUID() }),
  });
  const { access_token: token } = (await response.json()) as { access_token?: string };
  if (!token) throw new Error(`Sign-up failed: ${response.status}. Is the local stack running (pnpm dev:db)?`);
  return { id: decodeJwt(token).sub!, token };
}

export const processId = async (admin: Client) => (await admin.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]!.pid;

/** Waits until another connection waits for this one, and gives its process id. */
export const blockedBy = (admin: Client, pid: number) =>
  vi.waitFor(async () => {
    const { rows } = await admin.query<{ pid: number }>('select distinct pid from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))', [pid]);
    expect(rows).toHaveLength(1);
    return rows[0]!.pid;
  }, 4_000);
