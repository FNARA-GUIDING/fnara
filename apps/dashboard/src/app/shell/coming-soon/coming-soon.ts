import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { PageHeader } from '../../ui/page-header/page-header';
import { Panel } from '../../ui/panel/panel';

/** Holds the place of a page that is not built yet. */
@Component({
  selector: 'app-coming-soon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyState, PageHeader, Panel],
  templateUrl: './coming-soon.html',
})
export class ComingSoon {
  protected readonly page = inject(ActivatedRoute).snapshot.data as { heading: string; text: string };
}
