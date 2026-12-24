import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Badge } from '../../ui/badge/badge';
import { Panel } from '../../ui/panel/panel';

@Component({
  selector: 'app-health',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, Panel],
  templateUrl: './health.html',
})
export class Health {}
