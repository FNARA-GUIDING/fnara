import { Injectable } from '@angular/core';
import { BaseRouteReuseStrategy, type ActivatedRouteSnapshot } from '@angular/router';

/** Starts all pages anew in another workspace, so none can keep showing, or saving to, the one before. */
@Injectable()
export class WorkspaceReuse extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(future, current) && future.params['workspaceId'] === current.params['workspaceId'];
  }
}
