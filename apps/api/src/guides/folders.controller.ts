import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type { Folder, SaveFolder } from '@fnara/contracts';
import { saveFolderSchema } from '@fnara/contracts/schemas';
import { DatabaseError } from 'pg';
import { z } from 'zod';
import { CurrentProjectId } from '../access/access.js';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';

@Controller('v1/projects/:projectId/folders')
export class FoldersController {
  constructor(private readonly db: Database) {}

  @Get()
  list(@CurrentProjectId() projectId: string): Promise<Folder[]> {
    return this.db.query<Folder>('select id, name from folders where project_id = $1 order by lower(name), id', [projectId]);
  }

  @Post()
  create(@CurrentProjectId() projectId: string, @Body({ schema: saveFolderSchema }) { name }: SaveFolder): Promise<Folder> {
    return this.save('insert into folders (project_id, name) values ($1, $2) returning id, name', [projectId, name]);
  }

  @Patch(':folderId')
  rename(
    @CurrentProjectId() projectId: string,
    @Param('folderId', { schema: z.guid() }) folderId: string,
    @Body({ schema: saveFolderSchema }) { name }: SaveFolder,
  ): Promise<Folder> {
    return this.save('update folders set name = $2 where project_id = $1 and id = $3 returning id, name', [projectId, name, folderId]);
  }

  /** Its guides stay, in no folder. */
  @Delete(':folderId')
  @HttpCode(204)
  async delete(@CurrentProjectId() projectId: string, @Param('folderId', { schema: z.guid() }) folderId: string): Promise<void> {
    const deleted = await this.db.query('delete from folders where project_id = $1 and id = $2 returning id', [projectId, folderId]);
    if (deleted.length === 0) throw noFolder();
  }

  private async save(statement: string, values: unknown[]): Promise<Folder> {
    const [folder] = await this.db.query<Folder>(statement, values).catch((cause: unknown) => {
      const taken = cause instanceof DatabaseError && cause.constraint === 'folders_project_id_name_key';
      throw taken ? new ApiError('conflict', 'There is already a folder with this name. Choose another one.', { cause }) : cause;
    });
    if (!folder) throw noFolder();
    return folder;
  }
}

const noFolder = () => new ApiError('not_found', 'This folder does not exist. It may have been deleted.');
