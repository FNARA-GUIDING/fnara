import { Injectable, computed, signal } from '@angular/core';
import type { PeopleFilters, PeopleTab, PersonRules } from '@fnara/contracts';

export const NO_RULES: PersonRules = { match: 'all', rules: [] };

/**
 * What the list shows. It stays while somebody looks at a person, so the way back leads to the same list. Not in the
 * address, unlike other filters: a search is often a name or an email, and addresses end up in logs and in the history.
 */
@Injectable()
export class PeopleView {
  readonly search = signal('');
  readonly tab = signal<PeopleTab>('all');
  readonly rules = signal(NO_RULES);
  readonly page = signal(1);

  readonly filters = computed<PeopleFilters>(() => ({ search: this.search(), tab: this.tab(), rules: this.rules() }));
  readonly isFiltered = computed(() => this.search().trim() !== '' || this.rules().rules.length > 0);

  /** Another filter starts on the first page. */
  change({ search, tab, rules }: PeopleFilters): void {
    if (search !== undefined) this.search.set(search);
    if (tab !== undefined) this.tab.set(tab);
    if (rules !== undefined) this.rules.set(rules);
    this.page.set(1);
  }
}
