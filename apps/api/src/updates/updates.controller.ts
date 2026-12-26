import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import type { Account, CreateUpdate, GuideChanges, GuideTranslations, GuideVersion, DiscardChanges, RestoreGuideVersion, SaveGuideDraft, SaveTranslation, Update, UpdateFilters, UpdateSummary } from '@fnara/contracts';
import { createUpdateSchema, discardChangesSchema, languageCodeSchema, restoreGuideVersionSchema, saveGuideDraftSchema, saveTranslationSchema, updateFiltersSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import type { StageAction } from '../content/items.js';
import { stageActionSchema, versionNumberSchema } from '../content/params.js';
import { UpdatesService } from './updates.service.js';

const UpdateId = () => Param('updateId', { schema: z.guid() });

/** Publishing is `POST .../publish`, as for guides. */
@Controller('v1/projects/:projectId/updates')
export class UpdatesController {
  constructor(private readonly updates: UpdatesService) {}

  @Get()
  list(@CurrentProjectId() projectId: string, @Query({ schema: updateFiltersSchema }) filters: UpdateFilters): Promise<UpdateSummary[]> {
    return this.updates.list(projectId, filters);
  }

  @Post()
  create(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @Body({ schema: createUpdateSchema }) update: CreateUpdate): Promise<Update> {
    return this.updates.create(projectId, me.id, update);
  }

  @Get(':updateId')
  one(@CurrentProjectId() projectId: string, @UpdateId() id: string): Promise<Update> {
    return this.updates.one(projectId, id);
  }

  @Delete(':updateId')
  @HttpCode(204)
  delete(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @UpdateId() id: string): Promise<void> {
    return this.updates.delete(projectId, me.id, id);
  }

  @Put(':updateId/draft')
  saveDraft(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @UpdateId() id: string,
    @Body({ schema: saveGuideDraftSchema }) save: SaveGuideDraft,
  ): Promise<Update> {
    return this.updates.saveDraft(projectId, me.id, id, save);
  }

  @Get(':updateId/translations')
  translations(@CurrentProjectId() projectId: string, @UpdateId() id: string): Promise<GuideTranslations> {
    return this.updates.translations(projectId, id);
  }

  /** Only the lines that changed, as for a guide. */
  @Patch(':updateId/translations/:language')
  saveTranslation(
    @CurrentProjectId() projectId: string,
    @UpdateId() id: string,
    @Param('language', { schema: languageCodeSchema }) language: string,
    @Body({ schema: saveTranslationSchema }) save: SaveTranslation,
  ): Promise<Update> {
    return this.updates.saveTranslation(projectId, id, language, save);
  }

  @Get(':updateId/changes')
  changes(@CurrentProjectId() projectId: string, @UpdateId() id: string): Promise<GuideChanges> {
    return this.updates.changes(projectId, id);
  }

  @Get(':updateId/versions')
  versions(@CurrentProjectId() projectId: string, @UpdateId() id: string): Promise<GuideVersion[]> {
    return this.updates.versions(projectId, id);
  }

  /** Copies an old version into the draft. */
  @Post(':updateId/versions/:number/restore')
  @HttpCode(200)
  restore(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @UpdateId() id: string,
    @Param('number', { schema: versionNumberSchema }) number: number,
    @Body({ schema: restoreGuideVersionSchema }) { revision }: RestoreGuideVersion,
  ): Promise<Update> {
    return this.updates.restore(projectId, me.id, id, number, revision);
  }

  /** Puts the live version back into the draft, so nothing of it waits to be published. */
  @Post(':updateId/discard')
  @HttpCode(200)
  discard(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @UpdateId() id: string,
    @Body({ schema: discardChangesSchema }) seen: DiscardChanges,
  ): Promise<Update> {
    return this.updates.discard(projectId, me.id, id, seen);
  }

  /** `pause`, `resume`, `unpublish`, `archive` or `unarchive`, with the same meaning as for a guide. */
  @Post(':updateId/:action')
  @HttpCode(200)
  changeStage(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @UpdateId() id: string,
    @Param('action', { schema: stageActionSchema }) action: StageAction,
  ): Promise<Update> {
    return this.updates.changeStage(projectId, me.id, id, action);
  }
}
