import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PeopleView } from '../people-view';

/** Around the list and the people in it. The filters last as long as this is open, and never go to another account. */
@Component({
  selector: 'app-people-area',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet],
  providers: [PeopleView],
  templateUrl: './people-area.html',
})
export class PeopleArea {}
