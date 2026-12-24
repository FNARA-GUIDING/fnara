import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import type { Account, Member, MemberChange } from '@fnara/contracts';
import { memberChangeSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId, OwnerOnly } from '../access/access.js';
import { Database, type Queryable } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { changeMembers, changeMembersAsOwner, requireAnOwner } from './member-changes.js';

const MEMBER = 'a.id as "accountId", a.email, a.name, m.role';

@Controller('v1/projects/:projectId')
export class MembersController {
  constructor(private readonly db: Database) {}

  @Get('members')
  list(@CurrentProjectId() projectId: string): Promise<Member[]> {
    return this.db.query<Member>(
      `select ${MEMBER} from memberships m join accounts a on a.id = m.account_id
       where m.project_id = $1 order by m.created_at, a.id`,
      [projectId],
    );
  }

  @OwnerOnly()
  @Patch('members/:accountId')
  changeRole(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() caller: Account,
    @Param('accountId', { schema: z.guid() }) accountId: string,
    @Body({ schema: memberChangeSchema }) { role }: MemberChange,
  ): Promise<Member> {
    return changeMembersAsOwner(this.db, projectId, caller.id, async (tx) => {
      const [member] = await tx.query<Member>(
        `update memberships m set role = $3 from accounts a
         where a.id = m.account_id and m.project_id = $1 and m.account_id = $2 returning ${MEMBER}`,
        [projectId, accountId, role],
      );
      if (!member) throw notAMember();
      await requireAnOwner(tx, projectId);
      return member;
    });
  }

  @OwnerOnly()
  @Delete('members/:accountId')
  @HttpCode(204)
  remove(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() caller: Account,
    @Param('accountId', { schema: z.guid() }) accountId: string,
  ): Promise<void> {
    return changeMembersAsOwner(this.db, projectId, caller.id, (tx) => removeMember(tx, projectId, accountId));
  }

  @Post('leave')
  @HttpCode(204)
  leave(@CurrentProjectId() projectId: string, @CurrentAccount() { id }: Account): Promise<void> {
    return changeMembers(this.db, projectId, (tx) => removeMember(tx, projectId, id));
  }
}

async function removeMember(tx: Queryable, projectId: string, accountId: string): Promise<void> {
  const [removed] = await tx.query('delete from memberships where project_id = $1 and account_id = $2 returning account_id', [projectId, accountId]);
  if (!removed) throw notAMember();
  await requireAnOwner(tx, projectId);
}

const notAMember = () => new ApiError('not_found', 'This person is not a member of the workspace.');
