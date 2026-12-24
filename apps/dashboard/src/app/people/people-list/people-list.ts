import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, linkedSignal, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AttributeDefinition, PeoplePage, PeopleTab, PersonRules } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Avatar } from '../../ui/avatar/avatar';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { PageHeader } from '../../ui/page-header/page-header';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';
import { PeopleFilter } from '../people-filter/people-filter';
import { NO_RULES, PeopleView } from '../people-view';
import { personName, personNote } from '../person-name';
import { personRuleText } from '../rule-text';
import { ago, dateTime } from '../time';

const TABS: { tab: PeopleTab; label: string; empty: string; text: string }[] = [
  { tab: 'all', label: 'All', empty: 'No users yet', text: 'People show up here as soon as they open your site with the snippet on it.' },
  { tab: 'new', label: 'New', empty: 'Nobody new', text: 'People who came for the first time in the last 7 days show up here.' },
  { tab: 'active', label: 'Active', empty: 'Nobody active', text: 'People who were here in the last 30 days show up here.' },
  { tab: 'inactive', label: 'Inactive', empty: 'Nobody inactive', text: 'People who were not here in the last 30 days show up here.' },
];
/** Waits for a pause in the typing. */
const PAUSE_MS = 250;

/** The people on the customer's site, last seen first. */
@Component({
  selector: 'app-people-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Avatar, ButtonModule, EmptyState, Icon, InputTextModule, LoadState, PageHeader, Panel, PeopleFilter, RouterLink],
  templateUrl: './people-list.html',
})
export class PeopleList {
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  protected readonly current = inject(CurrentWorkspace);
  protected readonly view = inject(PeopleView);
  private pause?: ReturnType<typeof setTimeout>;

  protected readonly name = personName;
  protected readonly note = personNote;
  protected readonly ruleText = personRuleText;
  protected readonly ago = ago;
  protected readonly dateTime = dateTime;

  protected readonly people = resource({
    params: () => ({ ...this.view.filters(), page: this.view.page() }),
    loader: ({ params }) => this.api.post<PeoplePage>(this.current.apiPath('/people/search'), params),
  });
  /** The last answer stays while the next one loads, so the page does not jump with every letter. */
  protected readonly shown = linkedSignal<PeoplePage | undefined, PeoplePage | undefined>({
    source: () => (this.people.hasValue() ? this.people.value() : undefined),
    computation: (now, before) => now ?? before?.value,
  });
  protected readonly attributes = resource({
    loader: ({ abortSignal }) => this.api.get<AttributeDefinition[]>(this.current.apiPath('/people/attributes'), { signal: abortSignal }),
  });

  protected readonly tab = computed(() => TABS.find(({ tab }) => tab === this.view.tab())!);
  protected readonly tabs = computed(() => TABS.map(({ tab, label }) => ({ tab, label, count: this.shown()?.counts[tab].toLocaleString('en') })));
  private readonly total = computed(() => this.shown()?.counts[this.view.tab()] ?? 0);
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / (this.shown()?.pageSize ?? 1))));
  /** Read out after a search. */
  protected readonly summary = computed(() => `${this.total().toLocaleString('en')} ${this.total() === 1 ? 'user' : 'users'}`);

  protected readonly filtering = signal(false);
  protected readonly exporting = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.pause));
    // The last person of the last page was deleted, or fewer match now.
    effect(() => {
      if (this.people.hasValue() && this.view.page() > this.pages()) this.view.page.set(this.pages());
    });
  }

  protected search(text: string): void {
    clearTimeout(this.pause);
    this.pause = setTimeout(() => this.view.change({ search: text }), PAUSE_MS);
  }

  protected setRules(rules: PersonRules): void {
    this.view.change({ rules });
  }

  protected removeRule(index: number): void {
    const { match, rules } = this.view.rules();
    this.setRules({ match, rules: rules.filter((_, at) => at !== index) });
  }

  protected clear(field: HTMLInputElement): void {
    clearTimeout(this.pause);
    field.value = '';
    this.view.change({ search: '', rules: NO_RULES });
    field.focus();
  }

  /** Everybody in this tab who matches, not only this page. */
  protected async export(field: HTMLInputElement): Promise<void> {
    if (this.exporting()) return;
    // What was typed a moment ago counts too.
    clearTimeout(this.pause);
    if (field.value !== this.view.search()) this.view.change({ search: field.value });
    this.exporting.set(true);
    try {
      const file = await this.api.post<Blob>(this.current.apiPath('/people/export'), this.view.filters());
      const address = URL.createObjectURL(file);
      Object.assign(document.createElement('a'), { href: address, download: 'users.csv' }).click();
      // Some browsers read it a moment after the click.
      setTimeout(() => URL.revokeObjectURL(address), 60_000);
    } catch (error) {
      this.toasts.show(failureMessage(error));
    } finally {
      this.exporting.set(false);
    }
  }
}
