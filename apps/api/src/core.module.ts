import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import type { Request } from 'express';
import { AccessGuard } from './access/access.guard.js';
import { AccessTokens } from './access/access-tokens.js';
import { Database } from './database.js';
import { DEFAULT_EMAIL_LIMITS, EMAIL_LIMITS, EmailLimits } from './email/email-limits.js';
import { LogMailer, Mailer, MissingMailer } from './email/mailer.js';
import { ENV, type Env } from './env.js';
import { WEBSITE_CHECK, type WebsiteCheck } from './http/cors.js';
import { ErrorFilter } from './http/error.filter.js';
import { InputPipe } from './http/input.pipe.js';
import { ProjectKeys } from './keys/project-keys.js';
import { KnownKeys } from './sdk/known-keys.js';
import { DEFAULT_LIMITS, LIMITS, RateLimits } from './sdk/rate-limits.js';
import { SdkAccess } from './sdk/sdk-access.js';
import { SdkGuard } from './sdk/sdk.guard.js';
import { Storage } from './storage.js';
import { TurnedAway } from './sdk/turned-away.js';

/**
 * A preflight has no body, so no key to look at: every website gets a yes. The request that follows is checked.
 * If the preflight were refused, that request would never come, and the owner would not see the website.
 */
const websiteCheck =
  (sdk: SdkAccess): WebsiteCheck =>
  async (_origin: string, request: Request) =>
    request.method === 'OPTIONS' || (await sdk.check(request)).websiteAllowed;

/** What every feature relies on: sign-in, input checks, errors, the database, storage, keys and email. */
@Global()
@Module({})
export class CoreModule {
  static with(env: Env): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: ENV, useValue: env },
        { provide: WEBSITE_CHECK, useFactory: websiteCheck, inject: [SdkAccess] },
        { provide: LIMITS, useValue: DEFAULT_LIMITS },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_GUARD, useClass: SdkGuard },
        { provide: APP_PIPE, useClass: InputPipe },
        { provide: APP_FILTER, useClass: ErrorFilter },
        { provide: Mailer, useClass: env.API_EMAIL === 'log' ? LogMailer : MissingMailer },
        { provide: EMAIL_LIMITS, useValue: DEFAULT_EMAIL_LIMITS },
        AccessTokens,
        Database,
        EmailLimits,
        KnownKeys,
        ProjectKeys,
        RateLimits,
        SdkAccess,
        Storage,
        TurnedAway,
      ],
      exports: [ENV, Database, EmailLimits, KnownKeys, Mailer, ProjectKeys, RateLimits, Storage],
    };
  }
}
