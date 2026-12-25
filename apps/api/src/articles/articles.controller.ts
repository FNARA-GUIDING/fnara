import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import type {
  Account,
  Article,
  ArticleFilters,
  ArticleSummary,
  CreateArticle,
  GuideChanges,
  GuideVersion,
  NewOrder,
  DiscardChanges,
  RestoreGuideVersion,
  SaveGuideDraft,
  UpdateArticle,
} from '@fnara/contracts';
import { articleFiltersSchema, createArticleSchema, newOrderSchema, discardChangesSchema, restoreGuideVersionSchema, saveGuideDraftSchema, updateArticleSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import type { StageAction } from '../content/items.js';
import { stageActionSchema, versionNumberSchema } from '../content/params.js';
import { ArticlesService } from './articles.service.js';

const ArticleId = () => Param('articleId', { schema: z.guid() });

/** Publishing is `POST .../publish`, as for guides. */
@Controller('v1/projects/:projectId/articles')
export class ArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  @Get()
  list(@CurrentProjectId() projectId: string, @Query({ schema: articleFiltersSchema }) filters: ArticleFilters): Promise<ArticleSummary[]> {
    return this.articles.list(projectId, filters);
  }

  @Post()
  create(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @Body({ schema: createArticleSchema }) article: CreateArticle): Promise<Article> {
    return this.articles.create(projectId, me.id, article);
  }

  /** The articles of one collection, or of none. */
  @Put('order')
  @HttpCode(204)
  order(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @Body({ schema: newOrderSchema }) { ids }: NewOrder): Promise<void> {
    return this.articles.order(projectId, me.id, ids);
  }

  @Get(':articleId')
  one(@CurrentProjectId() projectId: string, @ArticleId() id: string): Promise<Article> {
    return this.articles.one(projectId, id);
  }

  @Patch(':articleId')
  move(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @ArticleId() id: string,
    @Body({ schema: updateArticleSchema }) { collectionId }: UpdateArticle,
  ): Promise<Article> {
    return this.articles.move(projectId, me.id, id, collectionId);
  }

  @Delete(':articleId')
  @HttpCode(204)
  delete(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @ArticleId() id: string): Promise<void> {
    return this.articles.delete(projectId, me.id, id);
  }

  @Put(':articleId/draft')
  saveDraft(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @ArticleId() id: string,
    @Body({ schema: saveGuideDraftSchema }) save: SaveGuideDraft,
  ): Promise<Article> {
    return this.articles.saveDraft(projectId, me.id, id, save);
  }

  @Get(':articleId/changes')
  changes(@CurrentProjectId() projectId: string, @ArticleId() id: string): Promise<GuideChanges> {
    return this.articles.changes(projectId, id);
  }

  @Get(':articleId/versions')
  versions(@CurrentProjectId() projectId: string, @ArticleId() id: string): Promise<GuideVersion[]> {
    return this.articles.versions(projectId, id);
  }

  /** Copies an old version into the draft. */
  @Post(':articleId/versions/:number/restore')
  @HttpCode(200)
  restore(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @ArticleId() id: string,
    @Param('number', { schema: versionNumberSchema }) number: number,
    @Body({ schema: restoreGuideVersionSchema }) { revision }: RestoreGuideVersion,
  ): Promise<Article> {
    return this.articles.restore(projectId, me.id, id, number, revision);
  }

  /** Puts the live version back into the draft, so nothing of it waits to be published. */
  @Post(':articleId/discard')
  @HttpCode(200)
  discard(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @ArticleId() id: string,
    @Body({ schema: discardChangesSchema }) seen: DiscardChanges,
  ): Promise<Article> {
    return this.articles.discard(projectId, me.id, id, seen);
  }

  /** `pause`, `resume`, `unpublish`, `archive` or `unarchive`, with the same meaning as for a guide. */
  @Post(':articleId/:action')
  @HttpCode(200)
  changeStage(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @ArticleId() id: string,
    @Param('action', { schema: stageActionSchema }) action: StageAction,
  ): Promise<Article> {
    return this.articles.changeStage(projectId, me.id, id, action);
  }
}
