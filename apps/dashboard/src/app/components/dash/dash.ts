import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-dash',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dash.html',
})
export class Dash {}
