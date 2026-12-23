import { type DynamicModule, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express, { type NextFunction, type Request, type Response } from 'express';
import { CoreModule } from './core.module.js';
import { ENV, type Env } from './env.js';
import { cleanText } from './events/clean-text.js';
import { EventWriter } from './events/event-writer.js';
import { EventsController } from './events/events.controller.js';
import { People } from './events/people.js';
import { HealthController } from './health.controller.js';
import { corsPolicies, WEBSITE_CHECK } from './http/cors.js';
import { withRequestContext } from './http/request-context.js';
import { KeysController } from './keys/keys.controller.js';
import { ProjectKeys } from './keys/project-keys.js';
import { MeController } from './me.controller.js';
import { isSdkPath } from './sdk/sdk-access.js';
import { WebsitesController } from './websites/websites.controller.js';

/** `sendBeacon` sends JSON as text, because that needs no preflight. */
const readSdkBody = express.json({ type: ['application/json', 'text/plain'], reviver: (_, value: unknown) => (typeof value === 'string' ? cleanText(value) : value) });

@Module({
  controllers: [HealthController, MeController, WebsitesController, KeysController, EventsController],
  providers: [ProjectKeys, EventWriter, People],
  exports: [ProjectKeys],
})
export class AppModule {
  static with(env: Env): DynamicModule {
    return { module: AppModule, imports: [CoreModule.with(env)] };
  }
}

/** What Nest cannot take from a module. */
export function configureApp(app: NestExpressApplication): void {
  const env = app.get<Env>(ENV);
  app.disable('x-powered-by');
  app.set('trust proxy', env.API_PROXY_HOPS);
  app.use(withRequestContext);
  // Before CORS, which needs the public key in the body to know whether the website is allowed.
  // Not `app.use(readSdkBody)`: Nest would take it for its own parser, and add none for the other routes.
  app.use((request: Request, response: Response, next: NextFunction) => (isSdkPath(request.path) ? readSdkBody(request, response, next) : next()));
  app.enableCors(corsPolicies(env.API_CORS_ORIGINS, app.get(WEBSITE_CHECK)));
}
