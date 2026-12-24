import { Module } from '@nestjs/common';
import { PublicPageController } from './public-page.controller.js';
import { UpdateLabelsController } from './update-labels.controller.js';
import { UpdatesController } from './updates.controller.js';
import { UpdatesPageSettingsController } from './updates-page-settings.controller.js';
import { UpdatesService } from './updates.service.js';

@Module({ controllers: [UpdatesController, UpdateLabelsController, UpdatesPageSettingsController, PublicPageController], providers: [UpdatesService] })
export class UpdatesModule {}
