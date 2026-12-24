import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Workspaces } from '../../core/workspaces/workspaces';
import { LoadState } from '../../ui/load-state/load-state';
import { Outside } from '../outside/outside';

/** The address without a path: goes on to the workspace that was open last, the list, or the first-run page. */
@Component({
  selector: 'app-start',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadState, Outside],
  templateUrl: './start.html',
})
export class Start {
  protected readonly workspaces = inject(Workspaces);

  constructor() {
    const router = inject(Router);
    effect(() => {
      const { mine } = this.workspaces;
      if (mine.hasValue()) void router.navigateByUrl(this.workspaces.startPage(mine.value() ?? []), { replaceUrl: true });
    });
  }
}
