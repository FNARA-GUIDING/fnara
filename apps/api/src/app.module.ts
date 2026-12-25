import { type DynamicModule, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { IncomingMessage } from 'node:http';
import { ArticlesModule } from './articles/articles.module.js';
import { AssetsModule } from './assets/assets.module.js';
import { CoreModule } from './core.module.js';
import { ENV, type Env } from './env.js';
import { cleanText } from './events/clean-text.js';
import { EventWriter } from './events/event-writer.js';
import { EventsController } from './events/events.controller.js';
import { FeedbackController } from './events/feedback.controller.js';
import { People } from './events/people.js';
import { GuidesModule } from './guides/guides.module.js';
import { HealthController } from './health.controller.js';
import { corsPolicies, WEBSITE_CHECK } from './http/cors.js';
import { withRequestContext } from './http/request-context.js';
import { KeysController } from './keys/keys.controller.js';
import { MeController } from './me.controller.js';
import { PeopleController } from './people/people.controller.js';
import { PeopleService } from './people/people.service.js';
import { PersonCheckService } from './people/person-check.service.js';
import { ReleasesModule } from './releases/releases.module.js';
import { ResultsModule } from './results/results.module.js';
import { isSdkPath } from './sdk/sdk-access.js';
import { StudioModule } from './studio/studio.module.js';
import { UpdatesModule } from './updates/updates.module.js';
import { WebsitesController } from './websites/websites.controller.js';
import { WorkspacesModule } from './workspaces/workspaces.module.js';

/** `sendBeacon` sends JSON as text, because that needs no preflight. */
const readSdkBody = express.json({ type: ['application/json', 'text/plain'], reviver: (_, value: unknown) => (typeof value === 'string' ? cleanText(value) : value) });

@Module({
  controllers: [HealthController, MeController, WebsitesController, KeysController, EventsController, FeedbackController, PeopleController],
  providers: [EventWriter, People, PeopleService, PersonCheckService],
})
export class AppModule {
  static with(env: Env): DynamicModule {
    const features = [WorkspacesModule, AssetsModule, GuidesModule, ArticlesModule, UpdatesModule, ReleasesModule, ResultsModule, StudioModule];
    return { module: AppModule, imports: [CoreModule.with(env), ...features] };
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
  // A long guide or article, or the order of thousands of them, does not fit in the usual 100 KB. After CORS, or the dashboard could not read why a body was refused.
  app.useBodyParser('json', { limit: '1mb', type: canBeLong });
  app.useBodyParser('json');
}

const canBeLong = ({ method, url = '', headers }: IncomingMessage) =>
  method === 'PUT' && /^\/v1\/projects\/[^/]+\/(?:(?:guides|articles|updates)\/[^/]+\/draft|(?:articles|collections|update-labels)\/order)\/?$/i.test(url) && /^application\/json\b/i.test(headers['content-type'] ?? '');
