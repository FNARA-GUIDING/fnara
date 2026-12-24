import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { Account, Publish, PublishResult, ReleaseInfo, Releases, WaitingChanges } from '@fnara/contracts';
import { publishSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId } from '../access/access.js';
import { Publisher } from './publisher.js';
import { ReleasesService } from './releases.service.js';

@Controller('v1/projects/:projectId')
export class ReleasesController {
  constructor(
    private readonly publisher: Publisher,
    private readonly releases: ReleasesService,
  ) {}

  @Post('publish')
  @HttpCode(200)
  publish(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @Body({ schema: publishSchema }) { itemIds }: Publish): Promise<PublishResult> {
    return this.publisher.publish(projectId, me.id, itemIds);
  }

  /** What `publish` would answer, without publishing. */
  @Post('publish/check')
  @HttpCode(200)
  check(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account, @Body({ schema: publishSchema }) { itemIds }: Publish): Promise<PublishResult> {
    return this.publisher.publish(projectId, me.id, itemIds, { onlyCheck: true });
  }

  @Get('changes')
  waiting(@CurrentProjectId() projectId: string): Promise<WaitingChanges> {
    return this.releases.waiting(projectId);
  }

  @Get('releases')
  list(@CurrentProjectId() projectId: string): Promise<Releases> {
    return this.releases.list(projectId);
  }

  /** Builds again from what is live. */
  @Post('releases')
  build(@CurrentProjectId() projectId: string, @CurrentAccount() me: Account): Promise<ReleaseInfo> {
    return this.releases.build(projectId, me.id);
  }

  @Post('releases/:number/restore')
  @HttpCode(200)
  goBack(
    @CurrentProjectId() projectId: string,
    @Param('number', { schema: z.coerce.number().int().positive().max(2_147_483_647) }) number: number,
  ): Promise<ReleaseInfo> {
    return this.releases.goBack(projectId, number);
  }
}
