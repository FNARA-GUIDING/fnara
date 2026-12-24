import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { GuideListItem, Overview, PeoplePage } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../core/api/api';
import { CurrentWorkspace } from '../core/workspaces/current-workspace';
import { statusOf } from '../guides/guide-status';
import { ChartPanel } from '../results/chart-panel/chart-panel';
import { daysInAddress } from '../results/days';
import { DaysPicker } from '../results/days-picker/days-picker';
import { change, completion, count } from '../results/numbers';
import { PeopleChart } from '../results/people-chart/people-chart';
import { EmptyState } from '../ui/empty-state/empty-state';
import { Icon } from '../ui/icon/icon';
import { ListRow } from '../ui/list-row/list-row';
import { LoadState } from '../ui/load-state/load-state';
import { PageHeader } from '../ui/page-header/page-header';
import { Panel } from '../ui/panel/panel';
import { Stats, type Stat } from '../ui/stats/stats';
import { lookRow } from './needs-look';
import { setupSteps } from './setup-steps';

/** More than this wait behind a button. */
const FIRST_LOOKS = 5;

/** The first page of a workspace: what to do, and then how it goes. */
@Component({
  selector: 'app-overview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, ChartPanel, DaysPicker, EmptyState, Icon, ListRow, LoadState, PageHeader, Panel, PeopleChart, RouterLink, Stats],
  templateUrl: './overview.html',
})
export class OverviewPage {
  private readonly api = inject(Api);
  protected readonly current = inject(CurrentWorkspace);

  protected readonly days = daysInAddress();
  protected readonly overview = resource({
    params: () => this.days(),
    loader: ({ params: days, abortSignal }) => this.api.get<Overview>(this.current.apiPath('/overview'), { query: { days: String(days) }, signal: abortSignal }),
  });
  protected readonly guides = resource({
    loader: ({ abortSignal }) => this.api.get<GuideListItem[]>(this.current.apiPath('/guides'), { signal: abortSignal }),
  });
  /** The last answer stays while another period loads, so the page does not jump. */
  protected readonly shown = linkedSignal<Overview | undefined, Overview | undefined>({
    source: () => (this.overview.hasValue() ? this.overview.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });
  private readonly guideList = computed(() => (this.guides.hasValue() ? this.guides.value() : []));

  protected readonly stats = computed((): Stat[] => {
    const { active, reached, completed } = this.shown()!;
    const live = this.guideList().filter((guide) => statusOf(guide) === 'published');
    const changed = live.filter(({ hasUnpublishedChanges }) => hasUnpublishedChanges).length;
    return [
      { label: 'Active users', value: count(active.now), ...change(active) },
      { label: 'Saw a guide', value: count(reached.now), ...change(reached) },
      { label: 'Completed one', ...completion(completed, reached) },
      { label: 'Live guides', value: count(live.length), note: changed ? `${count(changed)} with changes to publish` : undefined },
    ];
  });
  protected readonly nobody = computed(() => this.shown()!.perDay.every(({ reached, completed }) => !reached && !completed));

  protected readonly allLooks = signal(false);
  private readonly looks = computed(() => this.shown()!.needsLook.map(lookRow));
  protected readonly lookRows = computed(() => (this.allLooks() ? this.looks() : this.looks().slice(0, FIRST_LOOKS)));
  protected readonly moreLooks = computed(() => this.looks().length - this.lookRows().length);

  /** Whether the snippet ever reported somebody. Only asked when the numbers do not say so already. */
  private readonly known = resource({
    params: () => {
      const active = this.shown()?.active;
      return active && !active.now && !active.before ? true : undefined;
    },
    loader: async () => (await this.api.post<PeoplePage>(this.current.apiPath('/people/search'), {})).counts.all > 0,
  });
  /** Empty when all is done, and until that is certain. */
  protected readonly setup = computed(() => {
    const { active } = this.shown()!;
    const heard = active.now || active.before ? true : this.known.hasValue() ? this.known.value() : undefined;
    if (heard === undefined) return [];
    const steps = setupSteps({ website: this.current.workspace()?.website ?? null, guides: this.guideList(), heard });
    return steps.every(({ done }) => done) ? [] : steps;
  });
  protected readonly setupDone = computed(() => this.setup().filter(({ done }) => done).length);
}
