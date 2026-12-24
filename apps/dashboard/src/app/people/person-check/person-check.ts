import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, resource, signal } from '@angular/core';
import type { CheckResult, GuideSummary, PersonCheck } from '@fnara/contracts';
import { personCheckQuerySchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Badge } from '../../ui/badge/badge';
import { Callout } from '../../ui/callout/callout';
import { Dialog } from '../../ui/dialog/dialog';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import type { Tone } from '../../ui/tone';
import { checkLines, verdict } from './check-text';

const STAGES: Partial<Record<GuideSummary['stage'], string>> = { draft: ' (draft)', paused: ' (paused)', archived: ' (archived)' };

/** Answers "why did this person not see the guide?", with every rule and the value that decided it. */
@Component({
  selector: 'app-person-check',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, ButtonModule, Callout, Dialog, Icon, InputTextModule, LoadState],
  templateUrl: './person-check.html',
})
export class PersonCheckDialog {
  readonly personId = input.required<string>();
  readonly name = input.required<string>();
  /** Id of the guide to start with. */
  readonly start = input<string>();
  readonly closed = output<void>();

  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);

  protected readonly badges: Record<CheckResult, { label: string; tone: Tone }> = {
    passed: { label: 'Passed', tone: 'success' },
    waiting: { label: 'Waiting', tone: 'primary' },
    failed: { label: 'Failed', tone: 'danger' },
  };
  /** Not only the guides of the profile: a draft that nobody published is a common reason. */
  protected readonly guides = resource({
    loader: async ({ abortSignal }) => {
      const all = await this.api.get<GuideSummary[]>(this.current.apiPath('/guides'), { signal: abortSignal });
      return all.map(({ id, name, stage }) => ({ id, label: name + (STAGES[stage] ?? '') })).sort((a, b) => a.label.localeCompare(b.label));
    },
  });
  protected readonly guideId = linkedSignal(() => this.start() ?? '');
  /** The page that is checked. */
  protected readonly url = signal<string | undefined>(undefined);
  protected readonly wrong = signal(false);

  protected readonly check = resource({
    params: () => (this.guideId() ? { guideId: this.guideId(), url: this.url() } : undefined),
    loader: async ({ params: { guideId, url }, abortSignal }) => {
      const path = this.current.apiPath(`/people/${this.personId()}/guides/${guideId}/check`);
      const check = await this.api.get<PersonCheck>(path, { query: { url }, signal: abortSignal });
      return { check, lines: checkLines(check, url !== undefined) };
    },
  });
  protected readonly verdict = computed(() => (this.check.hasValue() ? verdict(this.check.value().check, this.name()) : ''));

  /** False when the address is wrong. */
  protected setPage(field: HTMLInputElement): boolean {
    const typed = field.value.trim();
    const { data } = personCheckQuerySchema.safeParse(typed ? { url: /^https?:\/\//i.test(typed) ? typed : `https://${typed}` } : {});
    this.wrong.set(!data);
    if (data) this.url.set(data.url);
    return !!data;
  }

  protected run(field: HTMLInputElement): void {
    const before = this.url();
    if (!this.setPage(field)) return field.focus();
    // The same question again: the person or the guide can have changed.
    if (this.url() === before) this.check.reload();
  }
}
