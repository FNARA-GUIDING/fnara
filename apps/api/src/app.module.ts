import { type DynamicModule, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { CoreModule } from './core.module.js';
import { ENV, type Env } from './env.js';
import { HealthController } from './health.controller.js';
import { corsPolicies, WEBSITE_CHECK } from './http/cors.js';
import { withRequestContext } from './http/request-context.js';
import { MeController } from './me.controller.js';
import { WorkspacesModule } from './workspaces/workspaces.module.js';

@Module({ controllers: [HealthController, MeController] })
export class AppModule {
  static with(env: Env): DynamicModule {
    return { module: AppModule, imports: [CoreModule.with(env), WorkspacesModule] };
  }
}

/** What Nest cannot take from a module. */
export function configureApp(app: NestExpressApplication): void {
  app.disable('x-powered-by');
  app.use(withRequestContext);
  app.enableCors(corsPolicies(app.get<Env>(ENV).API_CORS_ORIGINS, app.get(WEBSITE_CHECK)));
}
