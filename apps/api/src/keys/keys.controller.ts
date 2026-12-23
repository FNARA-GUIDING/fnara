import { Body, Controller, Get, Post } from '@nestjs/common';
import type { NewProjectKey, ProjectKey } from '@fnara/contracts';
import { newProjectKeySchema } from '@fnara/contracts/schemas';
import { CurrentProjectId, OwnerOnly } from '../access/access.js';
import { ProjectKeys } from './project-keys.js';

@Controller('v1/projects/:projectId/keys')
export class KeysController {
  constructor(private readonly keys: ProjectKeys) {}

  /** For editors too: they need the public key for the snippet. */
  @Get()
  list(@CurrentProjectId() projectId: string): Promise<ProjectKey[]> {
    return this.keys.list(projectId);
  }

  @OwnerOnly()
  @Post()
  replace(@CurrentProjectId() projectId: string, @Body({ schema: newProjectKeySchema }) { kind, keepOldForDays }: NewProjectKey): Promise<ProjectKey> {
    return this.keys.replace(projectId, kind, keepOldForDays);
  }
}
