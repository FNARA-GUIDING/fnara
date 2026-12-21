import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { loadEnv } from './env.js';

const env = loadEnv();
const app = await NestFactory.create(AppModule);

// Placeholder: tighten per environment. Netlify preview origins must be added for staging.
app.enableCors({ origin: env.API_CORS_ORIGINS.split(',').map((o) => o.trim()) });

await app.listen(env.API_PORT);
