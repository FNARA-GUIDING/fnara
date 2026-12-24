import { Module } from '@nestjs/common';
import { FoldersController } from './folders.controller.js';
import { GuidesController } from './guides.controller.js';
import { GuidesService } from './guides.service.js';

@Module({ controllers: [GuidesController, FoldersController], providers: [GuidesService] })
export class GuidesModule {}
