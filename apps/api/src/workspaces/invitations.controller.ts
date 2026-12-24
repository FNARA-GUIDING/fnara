import { createHash, randomBytes } from 'node:crypto';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import type { Account, Invitation, InvitationAnswer, NewInvitation, Workspace } from '@fnara/contracts';
import { invitationAnswerSchema, newInvitationSchema } from '@fnara/contracts/schemas';
import { z } from 'zod';
import { CurrentAccount, CurrentProjectId, OwnerOnly } from '../access/access.js';
import { Database } from '../database.js';
import { EmailLimits } from '../email/email-limits.js';
import { Mailer } from '../email/mailer.js';
import { ENV, type Env } from '../env.js';
import { ApiError } from '../http/api-error.js';
import { changeMembers, changeMembersAsOwner } from './member-changes.js';

const DAYS_VALID = 7;
const EXPIRES = `now() + interval '${DAYS_VALID} days'`;

type InvitationRow = Omit<Invitation, 'expiresAt'> & { expiresAt: Date };
const INVITATION = 'id, email, role, expires_at as "expiresAt"';
const toInvitation = (row: InvitationRow): Invitation => ({ ...row, expiresAt: row.expiresAt.toISOString() });

/** The token is only in the email. The database holds its hash. */
const newToken = () => randomBytes(32).toString('base64url');
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

@OwnerOnly()
@Controller('v1/projects/:projectId/invitations')
export class InvitationsController {
  constructor(
    private readonly db: Database,
    private readonly mailer: Mailer,
    private readonly limits: EmailLimits,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  async list(@CurrentProjectId() projectId: string): Promise<Invitation[]> {
    const rows = await this.db.query<InvitationRow>(
      `select ${INVITATION} from invitations where project_id = $1 and accepted_at is null order by created_at desc, id`,
      [projectId],
    );
    return rows.map(toInvitation);
  }

  @Post()
  async invite(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() caller: Account,
    @Body({ schema: newInvitationSchema }) { email, role }: NewInvitation,
  ): Promise<Invitation> {
    const token = newToken();
    const invitation = await changeMembersAsOwner(this.db, projectId, caller.id, async (tx) => {
      const [member] = await tx.query('select from memberships m join accounts a on a.id = m.account_id where m.project_id = $1 and a.email = $2', [projectId, email]);
      if (member) throw new ApiError('conflict', 'This person is already a member of the workspace.');
      // An expired invitation makes room for the new one.
      const [row] = await tx.query<InvitationRow>(
        `insert into invitations as i (project_id, email, role, token_hash, invited_by, expires_at) values ($1, $2, $3, $4, $5, ${EXPIRES})
         on conflict (project_id, email) where accepted_at is null do update
           set role = excluded.role, token_hash = excluded.token_hash, invited_by = excluded.invited_by, expires_at = excluded.expires_at, created_at = now()
           where i.expires_at <= now()
         returning ${INVITATION}`,
        [projectId, email, role, hash(token), caller.id],
      );
      if (!row) throw new ApiError('conflict', 'This address is already invited. Send the invitation again, or cancel it first.');
      this.count(caller, row.email);
      return toInvitation(row);
    });
    await this.send(projectId, caller, invitation, token);
    return invitation;
  }

  /** The link sent before stops working. */
  @Post(':invitationId/resend')
  @HttpCode(200)
  async resend(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() caller: Account,
    @Param('invitationId', { schema: z.guid() }) id: string,
  ): Promise<Invitation> {
    const token = newToken();
    const invitation = await changeMembersAsOwner(this.db, projectId, caller.id, async (tx) => {
      const [row] = await tx.query<InvitationRow>(
        `update invitations set token_hash = $3, expires_at = ${EXPIRES} where project_id = $1 and id = $2 and accepted_at is null returning ${INVITATION}`,
        [projectId, id, hash(token)],
      );
      if (!row) throw notOpen();
      this.count(caller, row.email);
      return toInvitation(row);
    });
    await this.send(projectId, caller, invitation, token);
    return invitation;
  }

  @Delete(':invitationId')
  @HttpCode(204)
  cancel(
    @CurrentProjectId() projectId: string,
    @CurrentAccount() caller: Account,
    @Param('invitationId', { schema: z.guid() }) id: string,
  ): Promise<void> {
    return changeMembersAsOwner(this.db, projectId, caller.id, async (tx) => {
      const [cancelled] = await tx.query('delete from invitations where project_id = $1 and id = $2 and accepted_at is null returning id', [projectId, id]);
      if (!cancelled) throw notOpen();
    });
  }

  /** Last in the transaction: throwing undoes the change, and what was refused before does not count. */
  private count(caller: Account, email: string): void {
    if (!this.limits.allow(caller.id, email)) {
      throw new ApiError('too_many_requests', 'Too many invitations were sent by you or to this address. Try again in an hour.');
    }
  }

  /** After the commit, so a slow provider holds no lock. When it fails, the invitation stays and can be sent again. */
  private async send(projectId: string, caller: Account, { email }: Invitation, token: string): Promise<void> {
    const [project] = await this.db.query<{ name: string }>('select name from projects where id = $1', [projectId]);
    if (!project) throw new ApiError('not_found', 'This workspace was deleted.');
    // After "#", so the token reaches no server log on the way.
    const link = `${this.env.API_CORS_ORIGINS[0]}/invitation#token=${token}`;
    try {
      await this.mailer.send({
        to: email,
        subject: `Join ${project.name} on Fnara`,
        text:
          `${nameInEmail(caller)} invited you to the workspace "${project.name}" on Fnara.\n\n` +
          `Accept the invitation: ${link}\n\n` +
          `The link works once, for ${DAYS_VALID} days, and only for ${email}. If you did not expect it, ignore this email.`,
      });
    } catch (cause) {
      throw new ApiError('unavailable', 'The invitation is saved, but the email could not be sent. Send it again in a moment.', { cause });
    }
  }
}

/** People choose their own name, so it stays short and on one line: it must not pass for text of ours. */
function nameInEmail({ name, email }: Account): string {
  const line = [...name.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim()].slice(0, 100).join('');
  if (line && email) return `${line} (${email})`;
  return line || email || 'Someone';
}

/** Outside a project: whoever accepts is not a member yet. */
@Controller('v1/invitations')
export class AcceptInvitationController {
  constructor(private readonly db: Database) {}

  @Post('accept')
  @HttpCode(200)
  async accept(@CurrentAccount() account: Account, @Body({ schema: invitationAnswerSchema }) { token }: InvitationAnswer): Promise<Workspace> {
    const [found] = await this.db.query<{ projectId: string }>('select project_id as "projectId" from invitations where token_hash = $1', [hash(token)]);
    if (!found) throw notValid();

    return changeMembers(this.db, found.projectId, async (tx) => {
      // Read again under the lock: it may just have been used, cancelled or replaced.
      const [invitation] = await tx.query<{ id: string; email: string; used: boolean; expired: boolean }>(
        'select id, email, accepted_at is not null as used, expires_at <= now() as expired from invitations where token_hash = $1',
        [hash(token)],
      );
      if (!invitation) throw notValid();
      if (invitation.email !== account.email) {
        throw new ApiError('forbidden', 'This invitation is for another email address. Sign in with the address that received it.');
      }
      if (invitation.used) throw new ApiError('conflict', 'This invitation was already used.');
      if (invitation.expired) throw new ApiError('conflict', 'This invitation has expired. Ask an owner of the workspace to send it again.');

      await tx.query('update invitations set accepted_at = now() where id = $1', [invitation.id]);
      // A member who changed their address can hold an invitation too. Their role stays.
      await tx.query(
        `insert into memberships (project_id, account_id, role) select project_id, $2, role from invitations where id = $1
         on conflict do nothing`,
        [invitation.id, account.id],
      );
      const [workspace] = (await tx.query<Workspace>(
        'select p.id, p.name, m.role from projects p join memberships m on m.project_id = p.id where p.id = $1 and m.account_id = $2',
        [found.projectId, account.id],
      )) as [Workspace];
      return workspace;
    });
  }
}

const notOpen = () => new ApiError('not_found', 'This invitation does not exist, or it was already accepted.');
const notValid = () => new ApiError('not_found', 'This invitation link does not work. It may have been cancelled or replaced by a newer one.');
