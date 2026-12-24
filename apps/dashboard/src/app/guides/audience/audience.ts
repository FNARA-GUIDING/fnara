import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, signal } from '@angular/core';
import type { AttributeDefinition, EventDefinition, PeoplePage, PersonRules, Repeat, Targeting } from '@fnara/contracts';
import { personRulesSchema } from '@fnara/contracts/schemas';
import { InputTextModule } from 'primeng/inputtext';
import { Api } from '../../core/api/api';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { Callout } from '../../ui/callout/callout';
import { Panel } from '../../ui/panel/panel';
import { type Draft, GuideEditor } from '../guide-editor';
import { dateProblems, pageContradictions, personContradictions } from './contradictions';
import { fromLocal, toLocal, zoneText } from './local-time';
import { PageRules } from './page-rules/page-rules';
import { PersonRulesField } from './person-rules/person-rules';
import { hasTrigger, startsByItself, summary } from './summary';
import { TriggerField } from './trigger-field/trigger-field';

export const MAX_DELAY = 600;
export const MAX_PRIORITY = 100;
/** People are counted after a pause in the typing. */
const COUNT_AFTER_MS = 400;

const REPEATS: { value: Repeat; label: string; hint: string }[] = [
  { value: 'once', label: 'Once', hint: 'Not again after they finish or close it.' },
  { value: 'until', label: 'Until they finish it', hint: 'When they close it, it comes back on their next visit.' },
  { value: 'always', label: 'Every time', hint: 'Also after they finish it.' },
];

const number = new Intl.NumberFormat('en');

/** The "Audience and timing" tab: who sees a guide, where and when. Everything is in the draft, so the guide page saves it. */
@Component({
  selector: 'app-audience',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Callout, InputTextModule, PageRules, Panel, PersonRulesField, TriggerField],
  templateUrl: './audience.html',
  host: { class: 'grid min-w-0 gap-5' },
})
export class AudienceTab {
  private readonly api = inject(Api);
  private readonly current = inject(CurrentWorkspace);
  private readonly editor = inject(GuideEditor);

  protected readonly targeting = computed(() => this.editor.draft().targeting);
  private readonly type = computed(() => this.editor.guide()!.type);
  protected readonly hasTrigger = computed(() => hasTrigger(this.type()));
  protected readonly startsByItself = computed(() => startsByItself(this.targeting().trigger));
  protected readonly sentences = computed(() => summary(this.type(), this.targeting()));

  protected readonly pageProblems = computed(() => pageContradictions(this.targeting().pages));
  protected readonly personProblems = computed(() => personContradictions(this.targeting().people));
  protected readonly dateProblems = computed(() => dateProblems(this.targeting()));

  protected readonly repeats = REPEATS;
  protected readonly repeatHint = computed(() => REPEATS.find(({ value }) => value === this.targeting().repeat)!.hint);
  protected readonly max = { delay: MAX_DELAY, priority: MAX_PRIORITY };
  /** The fields that hold something else than a whole number in their range. It is not saved. */
  protected readonly wrong = signal<{ delaySeconds?: boolean; priority?: boolean }>({});
  protected readonly dates = computed(() =>
    ([['startsAt', 'Start'], ['endsAt', 'End']] as const).map(([key, label]) => {
      const at = this.targeting()[key];
      return { key, label, local: toLocal(at), zone: zoneText(at) };
    }),
  );

  // Only suggestions: without them, names are typed.
  private readonly attributeList = resource({
    loader: ({ abortSignal }) => this.api.get<AttributeDefinition[]>(this.current.apiPath('/people/attributes'), { signal: abortSignal }),
  });
  private readonly eventList = resource({
    loader: ({ abortSignal }) => this.api.get<EventDefinition[]>(this.current.apiPath('/people/events'), { signal: abortSignal }),
  });
  protected readonly attributes = computed(() => (this.attributeList.hasValue() ? this.attributeList.value() : []));
  protected readonly events = computed(() => (this.eventList.hasValue() ? this.eventList.value() : []));

  /** As text, so that a change elsewhere in the draft counts nobody again. Null: a rule is not finished. */
  private readonly rulesText = computed(() => {
    const { data } = personRulesSchema.safeParse(this.targeting().people);
    return data ? JSON.stringify(data) : null;
  });
  private readonly asked = signal(this.rulesText());
  private readonly counted = resource({
    params: () => this.asked() ?? undefined,
    loader: async ({ params: text }) => {
      const rules = JSON.parse(text) as PersonRules;
      const matching = this.countPeople(rules);
      const [match, all] = await Promise.all([matching, rules.rules.length ? this.countPeople() : matching]);
      return { text, match, all };
    },
  });
  protected readonly count = computed((): { text: string; none?: boolean } => {
    const text = this.rulesText();
    if (!text) return { text: 'Finish the rules to see how many users match.' };
    if (this.asked() === text && this.counted.error()) return { text: 'We could not count the users who match.' };
    const counted = this.counted.hasValue() ? this.counted.value() : undefined;
    if (counted?.text !== text) return { text: 'Counting…' };
    const { match, all } = counted;
    if (!all) return { text: 'Your site has not sent any users yet, so there is nobody to count.' };
    if (!match) return { text: `None of the ${number.format(all)} users we know ${this.targeting().people.rules.length === 1 ? 'matches this rule' : 'matches these rules'}.`, none: true };
    return { text: match === all ? `All ${number.format(all)} users we know match.` : `${number.format(match)} of the ${number.format(all)} users we know ${match === 1 ? 'matches' : 'match'}.` };
  });

  constructor() {
    effect((onCleanup) => {
      const text = this.rulesText();
      const pause = setTimeout(() => this.asked.set(text), COUNT_AFTER_MS);
      onCleanup(() => clearTimeout(pause));
    });
  }

  protected change(change: Partial<Targeting>): void {
    this.editor.change((draft) => ({ ...draft, targeting: { ...draft.targeting, ...change } }) as Draft);
  }

  protected setNumber(key: 'delaySeconds' | 'priority', { value }: HTMLInputElement, max: number): void {
    const typed = Number(value);
    const fits = value.trim() !== '' && Number.isInteger(typed) && typed >= 0 && typed <= max;
    this.wrong.update((wrong) => ({ ...wrong, [key]: !fits }));
    if (fits) this.change({ [key]: typed });
  }

  protected setDate(key: 'startsAt' | 'endsAt', field: HTMLInputElement): void {
    // Half a date reads as an empty one. That does not remove the date that was there.
    if (field.validity.badInput) return;
    this.change({ [key]: fromLocal(field.value) });
  }

  private async countPeople(rules?: PersonRules): Promise<number> {
    return (await this.api.post<PeoplePage>(this.current.apiPath('/people/search'), rules ? { rules } : {})).counts.all;
  }
}
