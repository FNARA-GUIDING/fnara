import { Module } from '@nestjs/common';
import { AssetsCleanup } from './assets-cleanup.js';
import { AssetsController } from './assets.controller.js';
import { AssetsService } from './assets.service.js';

@Module({ controllers: [AssetsController], providers: [AssetsService, AssetsCleanup] })
export class AssetsModule {}
