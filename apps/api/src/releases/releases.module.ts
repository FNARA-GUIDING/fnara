import { Module } from '@nestjs/common';
import { ArticleFiles } from '../articles/article-files.js';
import { Publisher } from './publisher.js';
import { ReleaseFiles } from './release-files.js';
import { ReleaseSettingsController } from './release-settings.controller.js';
import { DEFAULT_RELEASE_POLL_MS, RELEASE_POLL_MS, ReleaseWorker } from './release-worker.js';
import { ReleasesController } from './releases.controller.js';
import { ReleasesService } from './releases.service.js';

@Module({
  controllers: [ReleasesController, ReleaseSettingsController],
  providers: [{ provide: RELEASE_POLL_MS, useValue: DEFAULT_RELEASE_POLL_MS }, ArticleFiles, Publisher, ReleaseFiles, ReleasesService, ReleaseWorker],
  exports: [ReleaseFiles],
})
export class ReleasesModule {}
