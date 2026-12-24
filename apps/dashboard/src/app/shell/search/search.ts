import { ChangeDetectionStrategy, Component, computed, inject, output, resource, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import type { SearchResults } from '@fnara/contracts';
import { Api } from '../../core/api/api';
import { failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { GUIDE_TYPES } from '../../guides/guide-types';
import { Modal } from '../../ui/dialog/modal';
import { Icon } from '../../ui/icon/icon';
import type { IconName } from '../../ui/icon/icons';
import { DOCS, NAVIGATION, PUBLISH } from '../pages';

interface Hit {
  label: string;
  /** Shown after the label. */
  note?: string;
  icon: IconName;
  /** In the workspace. */
  page: string;
}

const PAGES: Hit[] = [...NAVIGATION.flatMap(({ pages }) => pages), PUBLISH, DOCS].map(({ path, label, icon }) => ({ label, icon, page: path }));
/** Waits for a pause in the typing. */
const PAUSE_MS = 200;
/** The most that the API takes. */
const MAX_LENGTH = 200;

/** The search box: jumps to a page, guide, article or person of the workspace. The focus stays in the field, the arrow keys choose. */
@Component({
  selector: 'app-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Modal],
  templateUrl: './search.html',
})
export class Search {
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly workspace = inject(CurrentWorkspace);
  private readonly modal = viewChild.required(Modal);
  private pause?: ReturnType<typeof setTimeout>;

  protected readonly maxLength = MAX_LENGTH;
  protected readonly text = signal('');
  /** What to ask the API for. */
  private readonly asked = signal('');
  private readonly answer = resource({
    params: () => this.asked() || undefined,
    loader: async ({ params: text, abortSignal }) => ({
      text,
      found: await this.api.get<SearchResults>(this.workspace.apiPath('/search'), { query: { text }, signal: abortSignal }),
    }),
  });
  /** Undefined while an older text is still answered: Enter must not open something that was found for another one. */
  private readonly found = computed(() => {
    const answer = this.answer.hasValue() ? this.answer.value() : undefined;
    return answer?.text === this.text() ? answer?.found : undefined;
  });

  protected readonly groups = computed(() => {
    const text = this.text().toLowerCase();
    const { guides = [], articles = [], people = [] } = (text && this.found()) || {};
    let index = 0;
    return [
      { heading: 'Go to', hits: PAGES.filter(({ label }) => label.toLowerCase().includes(text)) },
      { heading: 'Guides', hits: guides.map(({ id, name, type }): Hit => ({ label: name, note: GUIDE_TYPES[type].label, icon: GUIDE_TYPES[type].icon, page: `guides/${id}` })) },
      { heading: 'Articles', hits: articles.map(({ id, title }): Hit => ({ label: title, icon: 'book', page: `knowledge/${id}` })) },
      { heading: 'Users', hits: people.map(({ id, name, email }): Hit => ({ label: name, note: email && email !== name ? email : undefined, icon: 'user', page: `users/${id}` })) },
    ]
      .filter(({ hits }) => hits.length > 0)
      .map(({ heading, hits }) => ({ heading, hits: hits.map((hit) => ({ ...hit, index: index++ })) }));
  });
  private readonly hits = computed(() => this.groups().flatMap(({ hits }) => hits));
  protected readonly chosen = signal(0);
  protected readonly problem = computed(() => {
    const error = this.text() && this.asked() === this.text() && !this.answer.isLoading() && this.answer.error();
    return error ? failureMessage(error) : null;
  });
  protected readonly status = computed(() => {
    if (this.problem()) return '';
    if (this.text() && !this.found()) return 'Searching…';
    return this.hits().length ? '' : `Nothing matches “${this.text()}”.`;
  });

  protected type(value: string): void {
    this.text.set(value.trim());
    this.chosen.set(0);
    clearTimeout(this.pause);
    this.pause = setTimeout(() => {
      // The same text again after a failure. Setting it changes nothing, so it would not be asked again.
      if (this.asked() === this.text() && this.answer.error()) this.answer.reload();
      this.asked.set(this.text());
    }, PAUSE_MS);
  }

  protected move(event: Event, by: -1 | 1): void {
    event.preventDefault();
    const count = this.hits().length;
    if (!count) return;
    this.chosen.update((index) => (index + by + count) % count);
    document.getElementById(`hit-${this.chosen()}`)?.scrollIntoView({ block: 'nearest' });
  }

  protected open(index = this.chosen()): void {
    const hit = this.hits()[index];
    if (!hit) return;
    this.modal().close();
    void this.router.navigateByUrl(this.workspace.url(hit.page));
  }
}
