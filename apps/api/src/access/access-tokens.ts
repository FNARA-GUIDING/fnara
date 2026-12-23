import { Inject, Injectable } from '@nestjs/common';
import { createRemoteJWKSet, errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify, type JWTVerifyOptions } from 'jose';
import { z } from 'zod';
import { ENV, type Env } from '../env.js';
import { ApiError } from '../http/api-error.js';

/** Checks access tokens from Supabase Auth. */
@Injectable()
export class AccessTokens {
  private readonly read: (token: string) => Promise<JWTPayload>;

  constructor(@Inject(ENV) env: Env) {
    const issuer = `${env.SUPABASE_URL}/auth/v1`;
    const claims: JWTVerifyOptions = { issuer, audience: 'authenticated', requiredClaims: ['exp', 'sub'] };

    // The configuration picks the kind of signature, never the token: else a public key could be used as a shared secret.
    if (env.SUPABASE_JWT_SECRET) {
      const secret = new TextEncoder().encode(env.SUPABASE_JWT_SECRET);
      this.read = async (token) => (await jwtVerify(token, secret, { ...claims, algorithms: ['HS256'] })).payload;
    } else {
      const keys = publicKeys(new URL(`${issuer}/.well-known/jwks.json`));
      this.read = async (token) => (await jwtVerify(token, keys, { ...claims, algorithms: ['RS256', 'ES256'] })).payload;
    }
  }

  /** The id of the account that the token belongs to. */
  async verify(token: string): Promise<string> {
    const payload = await this.read(token).catch((cause: unknown) => {
      throw cause instanceof ApiError ? cause : refused(reason(cause));
    });
    if (payload.role !== 'authenticated') throw refused('role');
    if (payload.is_anonymous === true) throw refused('anonymous');
    const accountId = z.guid().safeParse(payload.sub);
    if (!accountId.success) throw refused('account_id');
    return accountId.data;
  }
}

/** The reason is logged. */
const refused = (cause: string) => new ApiError('unauthorized', undefined, { cause });

/** jose's code, and the name of the claim that is wrong. Its messages and its `payload` can hold parts of the token. */
function reason(error: unknown): string {
  if (error instanceof errors.JWTClaimValidationFailed || error instanceof errors.JWTExpired) return `${error.code} ${error.claim}`;
  return error instanceof errors.JOSEError ? error.code : 'unreadable';
}

/** Failing to get the keys is our problem, not a bad token. */
function publicKeys(url: URL): JWTVerifyGetKey {
  const keys = createRemoteJWKSet(url);
  return async (header, token) => {
    try {
      return await keys(header, token);
    } catch (cause) {
      if (cause instanceof errors.JWKSNoMatchingKey || cause instanceof errors.JWKSMultipleMatchingKeys) throw cause;
      throw new ApiError('unavailable', undefined, { cause });
    }
  };
}
