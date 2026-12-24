import { Client } from 'pg';
import { z } from 'zod';

const originsSchema = z.string().transform((list, ctx) => {
  const origins = list.split(',').map((origin) => origin.trim()).filter(Boolean);
  for (const origin of origins) {
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      ctx.addIssue(`"${origin}" is not an origin. Write it like https://app.example.com, without a path or a slash at the end`);
    }
  }
  if (!origins.length) ctx.addIssue('Give at least one origin');
  return origins;
});

/** What is wrong with the address. Never quotes it, because it holds the password. */
function databaseProblem(address: string): string | undefined {
  const unreadable = 'Write it like postgres://fnara_api:<password>@<host>:5432/<database>. In the password, write # as %23, / as %2F and ? as %3F';
  if (!/^postgres(ql)?:/.test(address) || !URL.canParse(address)) return unreadable;
  // An unescaped character can also leave a valid address without a user.
  const { username, searchParams } = new URL(address);
  if (!username && !searchParams.get('user')) return unreadable;
  try {
    // Reads the address and its certificate files the way every connection will. It does not connect.
    const { user } = new Client({ connectionString: address });
    return /^(postgres|supabase_admin)(\.|$)/.test(user ?? '') ? 'Use the fnara_api role, not an administrator' : undefined;
  } catch (error) {
    const { syscall, path, code } = error as NodeJS.ErrnoException;
    return syscall ? `Cannot read the certificate file${path ? ` ${path}` : ''} (${code})` : unreadable;
  }
}

const envSchema = z.object({
  NODE_ENV: z.string().optional(),
  /** `log` writes emails, with their secret links, to the log. Unset: sending fails, because there is no provider yet. */
  API_EMAIL: z.enum(['log']).optional(),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  /** Comma-separated origins of the dashboard. Links in emails open the first one. */
  API_CORS_ORIGINS: originsSchema.prefault('http://localhost:4200'),
  /** Proxies between the caller and the API. With a wrong number, everyone seems to have one address, or can pretend to have any. */
  API_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  /** Encrypts signing secrets. Without it, a project cannot have one. */
  API_SECRETS_KEY: z
    .string()
    .regex(/^[A-Za-z0-9+/]{43}=$/, 'Use 32 random bytes in base64, for example from: openssl rand -base64 32')
    .transform((key) => Buffer.from(key, 'base64'))
    .optional(),
  /** Not `DATABASE_URL`, which is the administrator's and used by tooling. */
  API_DATABASE_URL: z.string().superRefine((address, ctx) => {
    const problem = databaseProblem(address);
    if (problem) ctx.addIssue(problem);
  }),
  SUPABASE_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, '')),
  /** Set only when Supabase Auth signs tokens with a shared secret (HS256). Unset: its public keys are used. */
  SUPABASE_JWT_SECRET: z.string().min(32).optional(),
  /** Opens storage. Unset: the API starts, and refuses pictures and publishing. */
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;
export const ENV = Symbol('ENV');

/** Throws with a readable message when the environment is invalid. An empty value counts as unset. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(Object.fromEntries(Object.entries(source).filter(([, value]) => value !== '')));
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
