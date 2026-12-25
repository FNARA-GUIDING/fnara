import { ChangeDetectionStrategy, Component, computed, model } from '@angular/core';
import type { PageRule } from '@fnara/contracts';
import { pageRuleSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Icon } from '../../../ui/icon/icon';

/** The most that a guide can have, of pages and of people. */
export const MAX_RULES = 20;

const KINDS: { op: PageRule['op']; label: string; example: string }[] = [
  { op: 'path_is', label: 'Path is', example: '/trips' },
  { op: 'path_starts_with', label: 'Path starts with', example: '/trips/' },
  { op: 'url_contains', label: 'Address contains', example: 'trips' },
  { op: 'url_not_contains', label: 'Address does not contain', example: 'admin' },
  { op: 'has_param', label: 'Address has the parameter', example: 'plan=pro' },
  { op: 'url_matches', label: 'Address matches the pattern', example: '/trips/[0-9]+$' },
];

/** On which pages a guide shows. */
@Component({
  selector: 'app-page-rules',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Icon, InputTextModule],
  templateUrl: './page-rules.html',
  host: { class: 'grid gap-4' },
})
export class PageRules {
  /** A model, so that the next event builds on this one also when the page was not drawn in between. */
  readonly rules = model.required<PageRule[]>();

  protected readonly kinds = KINDS;
  protected readonly maxRules = MAX_RULES;
  protected readonly rows = computed(() =>
    this.rules().map((rule) => ({
      ...rule,
      empty: !rule.value.trim(),
      wrong: rule.value.trim() ? (pageRuleSchema.safeParse(rule).error?.issues[0]?.message ?? '') : '',
      example: KINDS.find(({ op }) => op === rule.op)!.example,
    })),
  );

  protected add(): void {
    // Another page is what most people mean by a second rule.
    this.rules.set([...this.rules(), { op: 'path_starts_with', value: '', join: 'or' }]);
  }

  protected change(index: number, change: Partial<PageRule>): void {
    this.rules.set(this.rules().map((rule, at) => (at === index ? { ...rule, ...change } : rule)));
  }

  protected remove(index: number): void {
    this.rules.set(this.rules().filter((_, at) => at !== index));
  }
}
