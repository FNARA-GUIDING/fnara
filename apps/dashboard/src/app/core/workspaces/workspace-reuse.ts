import { Injectable } from '@angular/core';
import { BaseRouteReuseStrategy, type ActivatedRouteSnapshot } from '@angular/router';

/** Starts pages anew in another workspace, and for another guide, so none can keep showing, or saving to, the one before. */
@Injectable()
export class WorkspaceReuse extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(future, current) && future.params['workspaceId'] === current.params['workspaceId'] && future.params['guideId'] === current.params['guideId'];
  }
}
