import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { AccessGuard } from './access/access.guard.js';
import { AccessTokens } from './access/access-tokens.js';
import { Database } from './database.js';
import { ENV, type Env } from './env.js';
import { refuseEveryWebsite, WEBSITE_CHECK } from './http/cors.js';
import { ErrorFilter } from './http/error.filter.js';
import { InputPipe } from './http/input.pipe.js';

/** What every feature relies on: sign-in, input checks, errors and the database. */
@Global()
@Module({})
export class CoreModule {
  static with(env: Env): DynamicModule {
    return {
      module: CoreModule,
      providers: [
        { provide: ENV, useValue: env },
        { provide: WEBSITE_CHECK, useValue: refuseEveryWebsite },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_PIPE, useClass: InputPipe },
        { provide: APP_FILTER, useClass: ErrorFilter },
        AccessTokens,
        Database,
      ],
      exports: [ENV, Database],
    };
  }
}
