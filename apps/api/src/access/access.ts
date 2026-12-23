import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Account, MemberRole } from '@fnara/contracts';
import type { Request } from 'express';

export interface Access {
  account: Account;
  /** On routes with `:projectId`. */
  project?: { id: string; role: MemberRole };
}

/** Filled by the guard. */
export type RequestWithAccess = Request & { access?: Access };

export const PUBLIC = 'access:public';
export const OWNER_ONLY = 'access:owner-only';

/** Opens a route to callers who are not signed in. Has no effect on a route with `:projectId`. */
export const Public = () => SetMetadata(PUBLIC, true);

/** On a route with `:projectId`: editors get 403. Without it, any member may call the route. */
export const OwnerOnly = () => SetMetadata(OWNER_ONLY, true);

export const CurrentAccount = createParamDecorator((_: unknown, context: ExecutionContext): Account => access(context).account);
export const CurrentProjectId = createParamDecorator((_: unknown, context: ExecutionContext): string => project(context).id);
export const CurrentRole = createParamDecorator((_: unknown, context: ExecutionContext): MemberRole => project(context).role);

function access(context: ExecutionContext): Access {
  const { access } = context.switchToHttp().getRequest<RequestWithAccess>();
  if (!access) throw new Error('This route is public: it has no account');
  return access;
}

function project(context: ExecutionContext) {
  const { project } = access(context);
  if (!project) throw new Error('This route has no :projectId');
  return project;
}
