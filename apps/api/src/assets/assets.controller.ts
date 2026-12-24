import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import type { Account, NewPicture, Picture, PictureUpload } from '@fnara/contracts';
import { newPictureSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import { AssetsService } from './assets.service.js';

@Controller('v1/projects/:projectId/assets')
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}

  /** Gives a place to upload to. */
  @Post()
  start(@CurrentProjectId() projectId: string, @CurrentAccount() account: Account, @Body({ schema: newPictureSchema }) picture: NewPicture): Promise<PictureUpload> {
    return this.assets.start(projectId, account.id, picture);
  }

  /** Checks the uploaded file, and only then gives its public address. Safe to repeat. */
  @Post(':assetId/check')
  @HttpCode(200)
  check(@CurrentProjectId() projectId: string, @Param('assetId', { schema: z.guid() }) assetId: string): Promise<Picture> {
    return this.assets.check(projectId, assetId);
  }
}
