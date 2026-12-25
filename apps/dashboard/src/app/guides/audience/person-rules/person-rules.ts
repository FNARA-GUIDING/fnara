import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import type { AttributeDefinition, PersonRule, PersonRules } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Icon } from '../../../ui/icon/icon';
import { COMPARISONS, type AttributeType, type Comparison, compareWith, comparisonOf, comparisonsFor, startRule, valueField } from '../comparison';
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
  protected readonly rows = computed(() =>
    this.people().rules.map((rule) => {
      const type = this.typeOf(rule.trait);
      const value = 'value' in rule ? rule.value : undefined;
      return {
        rule,
        type,
        comparison: comparisonOf(rule),
        comparisons: comparisonsFor(rule, type),
        field: valueField(rule, type),
        value: String(value ?? ''),
        /** A day that also has a time shows without it. */
        time: typeof value === 'string' && valueField(rule, type) === 'date' && value.length > 10 ? value : '',
        note: !rule.trait.trim() ? 'Write or choose an attribute.' : value === '' ? 'Write a value.' : '',
      };
    }),
  );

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
    this.replace(index, { ...this.people().rules[index]!, value } as PersonRule);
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
    this.save(this.people().rules.map((before, at) => (at === index ? rule : before)));
  }

  private save(rules: PersonRule[]): void {
    this.people.set({ ...this.people(), rules });
  }
}
