import { Body, Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import type { Account, MemberRole, NewWorkspace, Workspace, WorkspaceChange, WorkspaceSummary } from '@fnara/contracts';
import { newWorkspaceSchema, workspaceChangeSchema } from '@fnara/contracts/schemas';
import { CurrentAccount, CurrentProjectId, CurrentRole, OwnerOnly } from '../access/access.js';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { ProjectKeys } from '../keys/project-keys.js';
import { KnownKeys } from '../sdk/known-keys.js';
import { changeMembersAsOwner } from './member-changes.js';

/** Enough for millions of events. */
const DELETE_SECONDS = 600;

@Controller('v1/projects')
export class WorkspacesController {
  constructor(
    private readonly db: Database,
    private readonly keys: ProjectKeys,
    private readonly knownKeys: KnownKeys,
  ) {}

  /** The caller's own. */
  @Get()
  list(@CurrentAccount() account: Account): Promise<WorkspaceSummary[]> {
    return this.db.query<WorkspaceSummary>(
      `select p.id, p.name, m.role,
         (select origin from allowed_origins where project_id = p.id order by created_at, origin limit 1) as website,
         (select count(*)::int from content_items where project_id = p.id and kind = 'guide' and stage <> 'archived') as guides
       from memberships m join projects p on p.id = m.project_id
       where m.account_id = $1 order by lower(p.name), p.id`,
      [account.id],
    );
  }

  @Post()
  create(@CurrentAccount() account: Account, @Body({ schema: newWorkspaceSchema }) { name, website }: NewWorkspace): Promise<Workspace> {
    return this.db.transaction(async (tx) => {
      const [project] = (await tx.query<{ id: string }>('insert into projects (name) values ($1) returning id', [name])) as [{ id: string }];
      await tx.query(`insert into memberships (project_id, account_id, role) values ($1, $2, 'owner')`, [project.id, account.id]);
      await tx.query('insert into allowed_origins (project_id, origin) values ($1, $2)', [project.id, website]);
      // Every release has a main language.
      await tx.query(`insert into project_languages (project_id, code, is_main) values ($1, 'en', true)`, [project.id]);
      await this.keys.create(tx, project.id, 'public');
      return { id: project.id, name, role: 'owner' };
    });
  }

  @Get(':projectId')
  async open(@CurrentProjectId() id: string, @CurrentRole() role: MemberRole): Promise<Workspace> {
    return { ...found(await this.db.query<{ id: string; name: string }>('select id, name from projects where id = $1', [id])), role };
  }

  @Patch(':projectId')
  async rename(
    @CurrentProjectId() id: string,
    @CurrentRole() role: MemberRole,
    @Body({ schema: workspaceChangeSchema }) { name }: WorkspaceChange,
  ): Promise<Workspace> {
    return { ...found(await this.db.query<{ id: string; name: string }>('update projects set name = $2 where id = $1 returning id, name', [id, name])), role };
  }

  /** With everything in it. The hourly clean-up (`AssetsCleanup`) removes its files from storage. */
  @OwnerOnly()
  @Delete(':projectId')
  @HttpCode(204)
  async remove(@CurrentProjectId() id: string, @CurrentAccount() caller: Account): Promise<void> {
    await changeMembersAsOwner(this.db, id, caller.id, (tx) => tx.query('delete from projects where id = $1', [id]), { seconds: DELETE_SECONDS });
    this.knownKeys.forget();
  }
}

/** It can be deleted between the guard's check and the query. */
function found<Row>([project]: Row[]): Row {
  if (!project) throw new ApiError('not_found', 'This workspace was deleted.');
  return project;
}
