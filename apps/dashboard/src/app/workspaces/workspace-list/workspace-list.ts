import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { Workspaces, websiteName, workspaceUrl } from '../../core/workspaces/workspaces';
import { Badge } from '../../ui/badge/badge';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { IconTile } from '../../ui/icon/icon-tile';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { PageHeader } from '../../ui/page-header/page-header';
import { Panel } from '../../ui/panel/panel';
import { NewWorkspaceDialog } from '../new-workspace/new-workspace';
import { Outside } from '../outside/outside';

@Component({
  selector: 'app-workspace-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, ButtonModule, EmptyState, Icon, IconTile, LoadState, NewWorkspaceDialog, Outside, PageHeader, Panel, RouterLink],
  templateUrl: './workspace-list.html',
})
export class WorkspaceList {
  protected readonly mine = inject(Workspaces).mine;
  protected readonly creating = signal(false);
  protected readonly websiteName = websiteName;
  protected readonly url = workspaceUrl;
  protected readonly roles = { owner: 'Owner', editor: 'Editor' };

  constructor() {
    // The number of guides changes while somebody works.
    this.mine.reload();
  }
}
