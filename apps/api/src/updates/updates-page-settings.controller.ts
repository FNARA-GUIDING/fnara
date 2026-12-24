import { Body, Controller, Get, Put } from '@nestjs/common';
import type { SaveUpdatesPageSettings, UpdatesPageSettings } from '@fnara/contracts';
import { saveUpdatesPageSettingsSchema } from '@fnara/contracts/schemas';
import { DatabaseError } from 'pg';
import { CurrentProjectId } from '../access/access.js';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';

@Controller('v1/projects/:projectId/updates-page')
export class UpdatesPageSettingsController {
  constructor(private readonly db: Database) {}

  @Get()
  async get(@CurrentProjectId() projectId: string): Promise<UpdatesPageSettings> {
    const [page] = await this.db.query<UpdatesPageSettings>('select slug, title, enabled from updates_pages where project_id = $1', [projectId]);
    return page ?? { slug: null, title: "What's new", enabled: false };
  }

  @Put()
  async save(@CurrentProjectId() projectId: string, @Body({ schema: saveUpdatesPageSettingsSchema }) { slug, title, enabled }: SaveUpdatesPageSettings): Promise<UpdatesPageSettings> {
    const [page] = await this.db
      .query<UpdatesPageSettings>(
        `insert into updates_pages (project_id, slug, title, enabled) values ($1, $2, $3, $4)
         on conflict (project_id) do update set slug = excluded.slug, title = excluded.title, enabled = excluded.enabled returning slug, title, enabled`,
        [projectId, slug, title, enabled],
      )
      .catch((cause: unknown) => {
        const taken = cause instanceof DatabaseError && cause.constraint === 'updates_pages_slug_key';
        throw taken ? new ApiError('conflict', 'This address is taken. Choose another one.', { cause }) : cause;
      });
    return page!;
  }
}
