import { createParamDecorator, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ApiError } from '../http/api-error.js';
import { covers, websiteOf } from '../websites/origins.js';
import { KnownKeys } from './known-keys.js';
import { RateLimits } from './rate-limits.js';
import { TurnedAway } from './turned-away.js';

interface Verdict {
  /** Whether the website may use the key. Then its page may read the answer, also when that is an error. */
  websiteAllowed: boolean;
  projectId?: string;
  refusal?: ApiError;
}

/** Filled by the guard. */
export type SdkRequest = Request & { sdkProjectId?: string };

/** Express ignores case in paths, so this does too. */
export const isSdkPath = (path: string) => /^\/sdk(\/|$)/i.test(path);

/** On a route under `/sdk`: the project that the public key belongs to. */
export const SdkProjectId = createParamDecorator((_: unknown, context: ExecutionContext): string => {
  const { sdkProjectId } = context.switchToHttp().getRequest<SdkRequest>();
  if (!sdkProjectId) throw new Error('This route is not under /sdk: it has no public key');
  return sdkProjectId;
});

/**
 * Decides whether a request to `/sdk/*` may continue. The public key is `projectKey` in the body.
 * Outside a browser anyone can send any `Origin`, so the limits also count for allowed websites.
 */
@Injectable()
export class SdkAccess {
  private readonly verdicts = new WeakMap<Request, Promise<Verdict>>();

  constructor(
    private readonly keys: KnownKeys,
    private readonly limits: RateLimits,
    private readonly turnedAway: TurnedAway,
  ) {}

  /** CORS and the guard both ask. The request is judged, and counted, once. */
  check(request: Request): Promise<Verdict> {
    const verdict = this.verdicts.get(request) ?? this.judge(request);
    this.verdicts.set(request, verdict);
    return verdict;
  }

  private async judge(request: Request): Promise<Verdict> {
    const { projectKey, person } = (request.body ?? {}) as { projectKey?: unknown; person?: unknown };
    const key = await this.keys.find(projectKey);
    if (!key) {
      return { websiteAllowed: false, refusal: new ApiError('unauthorized', 'This public key does not work. Copy the current one from the workspace.', { cause: 'public_key' }) };
    }
    const { projectId, origins } = key;
    const website = websiteOf(request.get('origin'));
    if (!website || !origins.some((allowed) => covers(allowed, website))) {
      if (website) this.turnedAway.add(projectId, website);
      return { websiteAllowed: false, projectId, refusal: new ApiError('forbidden', 'This website is not allowed to use this key. Add it to the allowed websites of the workspace.') };
    }
    const refusal = this.limits.allow(projectId, request.ip, person) ? undefined : new ApiError('too_many_requests');
    return { websiteAllowed: true, projectId, refusal };
  }
}
