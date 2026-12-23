import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, configureApp } from './app.module.js';
import { loadEnv } from './env.js';
import { AppLogger } from './http/app-logger.js';

const env = loadEnv();
const app = await NestFactory.create<NestExpressApplication>(AppModule.with(env), {
  logger: new AppLogger({ json: env.NODE_ENV === 'production' }),
});
configureApp(app);
app.enableShutdownHooks();

await app.listen(env.API_PORT);
