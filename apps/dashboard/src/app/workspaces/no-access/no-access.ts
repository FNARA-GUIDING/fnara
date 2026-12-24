import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { AuthService } from '../../core/auth/auth.service';
import { IconTile } from '../../ui/icon/icon-tile';
import { Panel } from '../../ui/panel/panel';
import { Outside } from '../outside/outside';

/** For a link to a workspace the person is no member of. It never says whether that workspace exists. */
@Component({
  selector: 'app-no-access',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, IconTile, Outside, Panel, RouterLink],
  templateUrl: './no-access.html',
})
export class NoAccess {
  protected readonly auth = inject(AuthService);
}
