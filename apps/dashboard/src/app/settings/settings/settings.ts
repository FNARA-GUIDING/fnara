import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { PageHeader } from '../../ui/page-header/page-header';

/** What is around every page of the settings: the title and the links between them. */
@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeader, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './settings.html',
})
export class Settings {
  protected readonly current = inject(CurrentWorkspace);
  protected readonly tabs = [
    { path: 'settings', label: 'General' },
    { path: 'settings/websites', label: 'Allowed websites' },
    { path: 'settings/appearance', label: 'Appearance' },
    { path: 'settings/languages', label: 'Languages' },
    { path: 'settings/limits', label: 'Frequency limits' },
    { path: 'settings/team', label: 'Team' },
    { path: 'settings/keys', label: 'Keys' },
  ];
}
