import { Module } from '@nestjs/common';
import { StudioCleanup } from './studio-cleanup.js';
import { DEFAULT_STUDIO_LIMITS, STUDIO_LIMITS, StudioLimits } from './studio-limits.js';
import { StudioLinksController } from './studio-links.controller.js';
import { StudioLinks } from './studio-links.service.js';
import { StudioSessionsController } from './studio-sessions.controller.js';
import { StudioSessions } from './studio-sessions.service.js';

@Module({
  controllers: [StudioLinksController, StudioSessionsController],
  providers: [{ provide: STUDIO_LIMITS, useValue: DEFAULT_STUDIO_LIMITS }, StudioCleanup, StudioLimits, StudioLinks, StudioSessions],
})
export class StudioModule {}
