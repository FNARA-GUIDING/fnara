import { ChangeDetectionStrategy, Component, computed, effect, input, model, signal, untracked } from '@angular/core';
import type { AttributeDefinition, PersonRule, PersonRules } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Icon } from '../../../ui/icon/icon';
import { COMPARISONS, type AttributeType, type Comparison, compareWith, comparisonOf, comparisonsFor, fitValue, startRule, type ValueField, valueField, valueProblem } from '../comparison';
import { MAX_RULES } from '../page-rules/page-rules';

/** Which people see a guide, by what the site said about them. */
@Component({
  selector: 'app-person-rules',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Icon, InputTextModule],
  templateUrl: './person-rules.html',
  host: { class: 'grid gap-4' },
})
export class PersonRulesField {
  /** A model, so that the next event builds on this one also when the page was not drawn in between. */
  readonly people = model.required<PersonRules>();
  /** What the site has sent, to choose from. */
  readonly attributes = input.required<AttributeDefinition[]>();

  protected readonly labels = COMPARISONS;
  protected readonly maxRules = MAX_RULES;
  /** The value that has the focus keeps its field, also when the type of its attribute arrives. */
  protected readonly held = signal<{ index: number; field: ValueField } | null>(null);
  /** The rules with a value from this visit. Only those are changed to fit their type: opening the tab changes nothing. */
  private readonly typed = new WeakSet<PersonRule>();
  protected readonly rows = computed(() =>
    this.people().rules.map((rule, index) => {
      const type = this.typeOf(rule.trait);
      const value = 'value' in rule ? rule.value : undefined;
      return {
        rule,
        type,
        comparison: comparisonOf(rule),
        comparisons: comparisonsFor(rule, type),
        field: this.held()?.index === index ? this.held()!.field : valueField(rule, type),
        value: String(value ?? ''),
        /** A day that also has a time shows without it. */
        time: typeof value === 'string' && valueField(rule, type) === 'date' && value.length > 10 ? value : '',
        problem: this.held()?.index === index && this.typed.has(rule) ? '' : valueProblem(rule, type),
        note: !rule.trait.trim() ? 'Write or choose an attribute.' : value === '' ? 'Write a value.' : '',
      };
    }),
  );

  constructor() {
    effect(() => {
      if (this.attributes().length) untracked(() => this.fit((index) => index !== this.held()?.index));
    });
  }

  protected leave(index: number): void {
    this.held.set(null);
    this.fit((at) => at === index);
  }

  private fit(which: (index: number) => boolean): void {
    const { rules } = this.people();
    const fitted = rules.map((rule, index) => (which(index) && this.typed.has(rule) ? fitValue(rule, this.typeOf(rule.trait)) : rule));
    if (fitted.some((rule, index) => rule !== rules[index])) this.save(fitted);
  }

  private typeOf(trait: string): AttributeType | undefined {
    return this.attributes().find(({ name }) => name === trait)?.type;
  }

  protected add(): void {
    const [first] = this.attributes();
    this.save([...this.people().rules, startRule(first?.name ?? '', first?.type)]);
  }

  /** Another attribute can be of another type, so the rule starts again, unless it still makes sense. */
  protected choose(index: number, name: string): void {
    const trait = name.trim();
    const type = this.typeOf(trait);
    const rule = { ...this.people().rules[index]!, trait };
    const fits = !type || (type === this.rows()[index]!.type && comparisonsFor(startRule(trait, type), type).includes(comparisonOf(rule)));
    this.replace(index, fits ? rule : startRule(trait, type));
  }

  protected compare(index: number, comparison: Comparison): void {
    const { rule, type } = this.rows()[index]!;
    this.replace(index, compareWith(rule, comparison, type));
  }

  protected write(index: number, value: string | number | boolean): void {
    const rule = { ...this.people().rules[index]!, value } as PersonRule;
    this.typed.add(rule);
    this.replace(index, rule);
  }

  /** Emptied, or not a number or a day: the last good value comes back. */
  protected writeExact(index: number, field: HTMLInputElement, kind: 'number' | 'date'): void {
    if (!field.value || !field.validity.valid) field.value = this.rows()[index]!.value.slice(0, kind === 'date' ? 10 : undefined);
    else this.write(index, kind === 'number' ? Number(field.value) : field.value);
  }

  protected remove(index: number): void {
    this.save(this.people().rules.filter((_, at) => at !== index));
  }

  protected setMatch(match: PersonRules['match']): void {
    this.people.set({ ...this.people(), match });
  }

  private replace(index: number, rule: PersonRule): void {
    if (this.typed.has(this.people().rules[index]!)) this.typed.add(rule);
    this.save(this.people().rules.map((before, at) => (at === index ? rule : before)));
  }

  private save(rules: PersonRule[]): void {
    this.people.set({ ...this.people(), rules });
  }
}
