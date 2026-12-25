import { Body, Controller, Param, Post } from '@nestjs/common';
import type { Account, NewStudioLink, StudioLink } from '@fnara/contracts';
import { newStudioLinkSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import { StudioLinks } from './studio-links.service.js';

@Controller('v1/projects/:projectId/guides/:guideId/studio-links')
export class StudioLinksController {
  constructor(private readonly links: StudioLinks) {}

  @Post()
  create(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() me: Account,
    @Param('guideId', { schema: z.guid() }) guideId: string,
    @Body({ schema: newStudioLinkSchema }) link: NewStudioLink,
  ): Promise<StudioLink> {
    return this.links.create(projectId, me.id, guideId, link);
  }
}
