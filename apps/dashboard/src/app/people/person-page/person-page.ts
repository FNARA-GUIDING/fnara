import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, linkedSignal, resource } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { PersonGuide, PersonProfile } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { Api } from '../../core/api/api';
import { ApiFailure, failureMessage } from '../../core/api/api-failure';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { GUIDE_TYPES } from '../../guides/guide-types';
import { StatusBadge } from '../../ui/badge/status-badge';
import { Callout } from '../../ui/callout/callout';
import { Confirm } from '../../ui/confirm/confirm';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { Icon } from '../../ui/icon/icon';
import { ListRow } from '../../ui/list-row/list-row';
import { LoadState } from '../../ui/load-state/load-state';
import { PageHeader } from '../../ui/page-header/page-header';
import { Panel } from '../../ui/panel/panel';
import { Toasts } from '../../ui/toasts/toasts';
import { PersonCheckDialog } from '../person-check/person-check';
import { personName } from '../person-name';
import { valueText } from '../rule-text';
import { ago, dateTime } from '../time';
import { activityText } from './activity-text';
import { answerText } from './answer-text';
import { progressText } from './progress-text';

/** One person: who they are, what they did, and why they do or do not see a guide. */
@Component({
  selector: 'app-person-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Callout, EmptyState, Icon, ListRow, LoadState, PageHeader, Panel, PersonCheckDialog, RouterLink, StatusBadge],
  templateUrl: './person-page.html',
  // Ids and values of visitors can be long and without a space.
  host: { class: 'block wrap-anywhere' },
})
export class PersonPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  protected readonly current = inject(CurrentWorkspace);

  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  protected readonly id = computed(() => this.params().get('userId')!);
  private left = false;

  protected readonly types = GUIDE_TYPES;
  protected readonly valueText = valueText;
  protected readonly ago = ago;
  protected readonly dateTime = dateTime;
  protected readonly activityText = activityText;
  protected readonly answerText = answerText;
  protected readonly progressText = progressText;

  protected readonly profile = resource({
    params: () => this.id(),
    loader: ({ params: id, abortSignal }) => this.api.get<PersonProfile>(this.path(id), { signal: abortSignal }),
  });
  /** Deleted, or an address that was never right. */
  protected readonly missing = computed(() => {
    const error = this.profile.error();
    return error instanceof ApiFailure && (error.code === 'not_found' || error.code === 'invalid_input');
  });
  protected readonly name = computed(() => (this.profile.hasValue() ? personName(this.profile.value()) : ''));
  protected readonly attributes = computed(() => (this.profile.hasValue() ? Object.entries(this.profile.value().traits).sort(([a], [b]) => a.localeCompare(b)) : []));

  // The search box can go from one person to another without a new page. These belong to one person.
  /** Set while the check is open. `guideId`: start with this guide. */
  protected readonly checking = linkedSignal<string, { guideId?: string } | null>({ source: this.id, computation: () => null });
  /** `delete`, or the id of the guide that is reset. */
  protected readonly busy = linkedSignal<string, string | null>({ source: this.id, computation: () => null });
  protected readonly problem = linkedSignal<string, string | null>({ source: this.id, computation: () => null });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.left = true));
  }

  protected async reset(guide: PersonGuide): Promise<void> {
    // Right after going to another person, the buttons of the one before are still there.
    if (!this.profile.hasValue()) return;
    // Before asking: the page can go to another person while the question is open.
    const id = this.id();
    // Only the browser of a user who is signed in asks the server how far they got, once a visit.
    const onSite = this.profile.value()?.type === 'known'
      ? 'On your site, the reset takes effect from their next visit, after 30 minutes without activity.'
      : 'They are not signed in, so their browser still remembers it and the reset changes nothing there.';
    const agreed = await this.confirm.ask({
      title: `Reset “${guide.name}” for ${this.name()}?`,
      text: `We forget how far they got. They stay counted in the guides list and the results, and their events and answers are kept. ${onSite}`,
      action: 'Reset guide',
    });
    if (agreed) await this.run(id, guide.id, () => this.api.post(`${this.path(id)}/guides/${guide.id}/reset`), () => {
      this.toasts.show('Guide reset');
      this.profile.reload();
    });
  }

  protected async delete(): Promise<void> {
    if (!this.profile.hasValue()) return;
    const id = this.id();
    const agreed = await this.confirm.ask({
      title: `Delete ${this.name()}?`,
      text: 'Everything we store about them goes too: attributes, progress, answers and activity. This cannot be undone. If they open your site again, they start as a new user.',
      action: 'Delete user',
      danger: true,
      typeToConfirm: 'delete',
    });
    if (agreed) await this.run(id, 'delete', () => this.api.delete(this.path(id)), () => {
      this.toasts.show('User deleted');
      void this.router.navigateByUrl(this.current.url('users'));
    });
  }

  /** Does nothing unless the person who was asked about is still open. `then` only runs if they still are. */
  private async run(id: string, what: string, action: () => Promise<unknown>, then: () => void): Promise<void> {
    const isOpen = () => !this.left && this.id() === id;
    if (!isOpen() || this.busy()) return;
    this.problem.set(null);
    this.busy.set(what);
    try {
      await action();
      if (isOpen()) then();
    } catch (error) {
      if (isOpen()) this.problem.set(failureMessage(error));
      else this.toasts.show(failureMessage(error));
    } finally {
      if (isOpen()) this.busy.set(null);
    }
  }

  private path(id: string): string {
    return this.current.apiPath(`/people/${encodeURIComponent(id)}`);
  }
}
