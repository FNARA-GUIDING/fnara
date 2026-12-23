import { Module } from '@nestjs/common';
import { Storage } from '../storage.js';
import { AssetsCleanup } from './assets-cleanup.js';
import { AssetsController } from './assets.controller.js';
import { AssetsService } from './assets.service.js';

@Module({ controllers: [AssetsController], providers: [Storage, AssetsService, AssetsCleanup] })
export class AssetsModule {}
