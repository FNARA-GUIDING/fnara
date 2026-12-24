import { Module } from '@nestjs/common';
import { ArticlesController } from './articles.controller.js';
import { ArticlesService } from './articles.service.js';
import { CollectionsController } from './collections.controller.js';

@Module({ controllers: [ArticlesController, CollectionsController], providers: [ArticlesService] })
export class ArticlesModule {}
