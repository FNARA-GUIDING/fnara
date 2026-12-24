import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { ButtonModule } from 'primeng/button';
import { Dialog } from '../../ui/dialog/dialog';
import { WorkspaceForm } from '../workspace-form/workspace-form';

@Component({
  selector: 'app-new-workspace',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Dialog, WorkspaceForm],
  templateUrl: './new-workspace.html',
})
export class NewWorkspaceDialog {
  readonly closed = output<void>();
}
