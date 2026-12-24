import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageHeader } from '../../ui/page-header/page-header';
import { Panel } from '../../ui/panel/panel';
import { Outside } from '../outside/outside';
import { WorkspaceForm } from '../workspace-form/workspace-form';

/** The first page of a new account. */
@Component({
  selector: 'app-welcome',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Outside, PageHeader, Panel, WorkspaceForm],
  templateUrl: './welcome.html',
})
export class Welcome {}
