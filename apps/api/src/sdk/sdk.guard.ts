import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { requestContext } from '../http/request-context.js';
import { isSdkPath, SdkAccess, type SdkRequest } from './sdk-access.js';

/** Runs on every route, and checks those under `/sdk`: public key, website and limits. They also need `@Public()`, since nobody signs in there. */
@Injectable()
export class SdkGuard implements CanActivate {
  constructor(private readonly access: SdkAccess) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<SdkRequest>();
    if (!isSdkPath(request.path)) return true;
    const { projectId, refusal } = await this.access.check(request);
    const log = requestContext.getStore();
    if (log && projectId) log.projectId = projectId;
    if (refusal) throw refusal;
    request.sdkProjectId = projectId;
    return true;
  }
}
