import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Account, MemberRole } from '@fnara/contracts';
import { z } from 'zod';
import { Database } from '../database.js';
import { ApiError } from '../http/api-error.js';
import { requestContext } from '../http/request-context.js';
import { type Access, OWNER_ONLY, PUBLIC, type RequestWithAccess } from './access.js';
import { AccessTokens } from './access-tokens.js';

/**
 * Runs on every route. Unless the route is `@Public()`, the caller must be signed in.
 * If it has `:projectId`, the caller must also be a member of that project.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokens,
    private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAccess>();
    const flag = (key: string) => this.reflector.getAllAndOverride<boolean>(key, [context.getHandler(), context.getClass()]) ?? false;
    const { projectId } = request.params as { projectId?: string };
    const ownerOnly = flag(OWNER_ONLY);

    // A route written in a way that would skip the project check fails for everyone. Braces mark optional parts.
    const { path } = request.route as { path: string };
    if (projectId === undefined && (ownerOnly || /\/projects\/[^/]*[:*]/i.test(path.replace(/[{}]/g, '')))) throw new Error(`${path} must call its project :projectId`);

    if (projectId === undefined && flag(PUBLIC)) return true;

    const log = requestContext.getStore();
    const account = await this.account(request.get('authorization'));
    const access: Access = { account };
    if (log) log.accountId = account.id;

    if (projectId !== undefined) {
      access.project = await this.project(projectId, account.id);
      if (log) log.projectId = access.project.id;
      if (ownerOnly && access.project.role !== 'owner') throw new ApiError('forbidden');
    }
    request.access = access;
    return true;
  }

  private async account(authorization = ''): Promise<Account> {
    const token = /^Bearer +(\S+)$/i.exec(authorization)?.[1];
    if (!token) throw new ApiError('unauthorized', undefined, { cause: 'no_token' });
    const id = await this.tokens.verify(token);
    const [account] = await this.db.query<Account>('select id, email, name from accounts where id = $1', [id]);
    // Deleted, while the token is still valid.
    if (!account) throw new ApiError('unauthorized', undefined, { cause: 'account_deleted' });
    return account;
  }

  /** One answer for a wrong id, an unknown project and someone else's, so nobody learns which projects exist. */
  private async project(given: string, accountId: string): Promise<NonNullable<Access['project']>> {
    const id = z.guid().safeParse(given).data?.toLowerCase();
    const [member] = id
      ? await this.db.query<{ role: MemberRole }>('select role from memberships where project_id = $1 and account_id = $2', [id, accountId])
      : [];
    if (!id || !member) throw new ApiError('not_found', 'This workspace does not exist, or you are not a member of it.');
    return { id, role: member.role };
  }
}
