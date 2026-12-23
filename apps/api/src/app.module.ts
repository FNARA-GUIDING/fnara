import { type DynamicModule, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IncomingMessage } from 'node:http';
import { CoreModule } from './core.module.js';
import { ENV, type Env } from './env.js';
import { GuidesModule } from './guides/guides.module.js';
import { HealthController } from './health.controller.js';
import { corsPolicies, WEBSITE_CHECK } from './http/cors.js';
import { withRequestContext } from './http/request-context.js';
import { MeController } from './me.controller.js';

@Module({ controllers: [HealthController, MeController] })
export class AppModule {
  static with(env: Env): DynamicModule {
    return { module: AppModule, imports: [CoreModule.with(env), GuidesModule] };
  }
}

/** What Nest cannot take from a module. */
export function configureApp(app: NestExpressApplication): void {
  app.disable('x-powered-by');
  app.use(withRequestContext);
  app.enableCors(corsPolicies(app.get<Env>(ENV).API_CORS_ORIGINS, app.get(WEBSITE_CHECK)));
  // A long guide does not fit in the usual 100 KB.
  app.useBodyParser('json', { limit: '1mb', type: isDraft });
  app.useBodyParser('json');
}

const isDraft = ({ method, url = '', headers }: IncomingMessage) =>
  method === 'PUT' && /^\/v1\/projects\/[^/]+\/guides\/[^/]+\/draft\/?$/i.test(url) && /^application\/json\b/i.test(headers['content-type'] ?? '');
