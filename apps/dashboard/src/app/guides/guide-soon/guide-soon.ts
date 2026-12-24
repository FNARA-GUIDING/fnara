import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { Panel } from '../../ui/panel/panel';

/** Holds the place of a tab that is not built yet. */
@Component({
  selector: 'app-guide-soon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyState, Panel],
  templateUrl: './guide-soon.html',
})
export class GuideSoon {
  protected readonly text = inject(ActivatedRoute).snapshot.data['text'] as string;
}
