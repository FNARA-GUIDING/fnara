import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import type {
  Account,
  CreateGuide,
  Guide,
  GuideChanges,
  GuideFilters,
  GuideHistoryEntry,
  GuideListItem,
  GuideTranslations,
  RestoreGuideVersion,
  SaveGuideDraft,
  SaveTranslation,
  UpdateGuide,
} from '@fnara/contracts';
import {
  createGuideSchema,
  guideFiltersSchema,
  languageCodeSchema,
  restoreGuideVersionSchema,
  saveGuideDraftSchema,
  saveTranslationSchema,
  updateGuideSchema,
} from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import { GuidesService } from './guides.service.js';

const GuideId = () => Param('guideId', { schema: z.guid() });

@Controller('v1/projects/:projectId/guides')
export class GuidesController {
  constructor(private readonly guides: GuidesService) {}

  @Get()
  list(@CurrentProjectId() projectId: string, @Query({ schema: guideFiltersSchema }) filters: GuideFilters): Promise<GuideListItem[]> {
    return this.guides.list(projectId, filters);
  }

  @Post()
  create(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @Body({ schema: createGuideSchema }) guide: CreateGuide): Promise<Guide> {
    return this.guides.create(projectId, me.id, guide);
  }

  @Get(':guideId')
  one(@CurrentProjectId() projectId: string, @GuideId() id: string): Promise<Guide> {
    return this.guides.one(projectId, id);
  }

  /** Renames it, or moves it to a folder. */
  @Patch(':guideId')
  update(@CurrentProjectId() projectId: string, @GuideId() id: string, @Body({ schema: updateGuideSchema }) change: UpdateGuide): Promise<Guide> {
    return this.guides.update(projectId, id, change);
  }

  @Delete(':guideId')
  @HttpCode(204)
  delete(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @GuideId() id: string): Promise<void> {
    return this.guides.delete(projectId, me.id, id);
  }

  @Put(':guideId/draft')
  saveDraft(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @GuideId() id: string,
    @Body({ schema: saveGuideDraftSchema }) save: SaveGuideDraft,
  ): Promise<Guide> {
    return this.guides.saveDraft(projectId, me.id, id, save);
  }

  @Get(':guideId/translations')
  translations(@CurrentProjectId() projectId: string, @GuideId() id: string): Promise<GuideTranslations> {
    return this.guides.translations(projectId, id);
  }

  /** Lines whose text is not in the draft any more are left out. */
  @Patch(':guideId/translations/:language')
  saveTranslation(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @GuideId() id: string,
    @Param('language', { schema: languageCodeSchema }) language: string,
    @Body({ schema: saveTranslationSchema }) save: SaveTranslation,
  ): Promise<Guide> {
    return this.guides.saveTranslation(projectId, me.id, id, language, save);
  }

  @Post(':guideId/duplicate')
  duplicate(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @GuideId() id: string): Promise<Guide> {
    return this.guides.duplicate(projectId, me.id, id);
  }

  @Post(':guideId/pause')
  @HttpCode(200)
  pause(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @GuideId() id: string): Promise<Guide> {
    return this.guides.changeStage(projectId, me.id, id, 'pause');
  }

  @Post(':guideId/resume')
  @HttpCode(200)
  resume(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @GuideId() id: string): Promise<Guide> {
    return this.guides.changeStage(projectId, me.id, id, 'resume');
  }

  /** Puts the live version back into the draft, so nothing of it waits to be published. */
  @Post(':guideId/discard')
  @HttpCode(200)
  discard(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @GuideId() id: string,
    @Body({ schema: restoreGuideVersionSchema }) { revision }: RestoreGuideVersion,
  ): Promise<Guide> {
    return this.guides.discard(projectId, me.id, id, revision);
  }

  /** Back to a draft that was never live. Its versions stay in the history. */
  @Post(':guideId/unpublish')
  @HttpCode(200)
  unpublish(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @GuideId() id: string): Promise<Guide> {
    return this.guides.changeStage(projectId, me.id, id, 'unpublish');
  }

  @Post(':guideId/archive')
  @HttpCode(200)
  archive(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @GuideId() id: string): Promise<Guide> {
    return this.guides.changeStage(projectId, me.id, id, 'archive');
  }

  @Post(':guideId/unarchive')
  @HttpCode(200)
  unarchive(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @GuideId() id: string): Promise<Guide> {
    return this.guides.changeStage(projectId, me.id, id, 'unarchive');
  }

  @Get(':guideId/changes')
  changes(@CurrentProjectId() projectId: string, @GuideId() id: string): Promise<GuideChanges> {
    return this.guides.changes(projectId, id);
  }

  @Get(':guideId/versions')
  versions(@CurrentProjectId() projectId: string, @GuideId() id: string): Promise<GuideHistoryEntry[]> {
    return this.guides.versions(projectId, id);
  }

  /** Copies an old version into the draft. */
  @Post(':guideId/versions/:number/restore')
  @HttpCode(200)
  restore(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @GuideId() id: string,
    @Param('number', { schema: z.coerce.number().int().positive().max(2_147_483_647) }) number: number,
    @Body({ schema: restoreGuideVersionSchema }) { revision }: RestoreGuideVersion,
  ): Promise<Guide> {
    return this.guides.restore(projectId, me.id, id, number, revision);
  }
}
