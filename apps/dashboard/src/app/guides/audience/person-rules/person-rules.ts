import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, effect, inject, input, model, signal, untracked } from '@angular/core';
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
  private readonly injector = inject(Injector);
  /**
   * The value that has the focus keeps its field, also when the type of its attribute arrives. It is held by the rule
   * itself: when the rules change from outside, it is let go.
   */
  protected readonly held = signal<{ rule: PersonRule; field: ValueField } | null>(null);
  /** The rules with a value from this visit. Only those are changed to fit their type: opening the tab changes nothing. */
  private readonly typed = new WeakSet<PersonRule>();
  protected readonly rows = computed(() =>
    this.people().rules.map((rule) => {
      const held = this.held()?.rule === rule ? this.held() : null;
      const type = this.typeOf(rule.trait);
      const value = 'value' in rule ? rule.value : undefined;
      return {
        rule,
        type,
        comparison: comparisonOf(rule),
        comparisons: comparisonsFor(rule, type),
        field: held ? held.field : valueField(rule, type),
        value: String(value ?? ''),
        /** A day that also has a time shows without it. */
        time: typeof value === 'string' && valueField(rule, type) === 'date' && value.length > 10 ? value : '',
        problem: held && this.typed.has(rule) ? '' : valueProblem(rule, type),
        note: !rule.trait.trim() ? 'Write or choose an attribute.' : value !== '' ? '' : type === 'number' ? 'Write a number, like 12.' : type === 'boolean' ? 'Choose yes or no.' : 'Write a value.',
      };
    }),
  );

  constructor() {
    effect(() => {
      if (this.attributes().length) untracked(() => this.fit((rule) => rule !== this.held()?.rule));
    });
  }

  /** By the rule as it is now: a click from the attribute gets here before the page shows its new field. */
  protected hold(index: number, control: HTMLInputElement | HTMLSelectElement): void {
    const rule = this.people().rules[index]!;
    const field = valueField(rule, this.typeOf(rule.trait));
    if (!field) return;
    this.held.set({ rule, field });
    // The control that got the focus is about to be swapped for another one, which then gets it.
    if (field !== (control instanceof HTMLSelectElement ? 'boolean' : control.type)) {
      const around = control.parentElement!;
      afterNextRender(
        () => {
          // Only when the swap took the focus away: whoever has moved on stays there.
          if (document.activeElement === document.body) around.querySelector<HTMLElement>('input, select')?.focus();
        },
        { injector: this.injector },
      );
    }
  }

  protected leave(index: number): void {
    this.held.set(null);
    const left = this.people().rules[index];
    this.fit((rule) => rule === left);
  }

  private fit(which: (rule: PersonRule) => boolean): void {
    const { rules } = this.people();
    const fitted = rules.map((rule) => (which(rule) && this.typed.has(rule) ? fitValue(rule, this.typeOf(rule.trait)) : rule));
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
    const next = compareWith(rule, comparison, type);
    // "contains" takes any text: with another comparison, a typed one has to fit the type.
    this.replace(index, this.typed.has(rule) ? fitValue(next, type) : next);
  }

  protected write(index: number, kind: ValueField, value: string | number | boolean): void {
    if (!this.takes(index, kind)) return;
    const rule = { ...this.people().rules[index]!, value } as PersonRule;
    this.typed.add(rule);
    this.replace(index, rule);
  }

  /** Emptied, or not a number or a day: the last good value comes back. */
  protected writeExact(index: number, field: HTMLInputElement, kind: 'number' | 'date'): void {
    if (!this.takes(index, kind)) return;
    // A number too long to be kept exactly is not taken either.
    if (!field.value || !field.validity.valid || (kind === 'number' && Math.abs(Number(field.value)) > Number.MAX_SAFE_INTEGER)) field.value = this.rows()[index]!.value.slice(0, kind === 'date' ? 10 : undefined);
    else this.write(index, kind, kind === 'number' ? Number(field.value) : field.value);
  }

  /**
   * Whether the rule still has the field that writes. A key can reach the old one before the page has swapped it, and
   * would give the rule a value that its type does not take.
   */
  private takes(index: number, kind: ValueField): boolean {
    const rule = this.people().rules[index];
    // A field that is removed with its rule still sends `change`.
    if (!rule) return false;
    const held = this.held();
    return kind === (held?.rule === rule ? held.field : valueField(rule, this.typeOf(rule.trait)));
  }

  protected remove(index: number): void {
    this.save(this.people().rules.filter((_, at) => at !== index));
  }

  protected setMatch(match: PersonRules['match']): void {
    this.people.set({ ...this.people(), match });
  }

  private replace(index: number, rule: PersonRule): void {
    const before = this.people().rules[index]!;
    if (this.typed.has(before)) this.typed.add(rule);
    const held = this.held();
    if (held?.rule === before) this.held.set({ rule, field: held.field });
    this.save(this.people().rules.map((before, at) => (at === index ? rule : before)));
  }

  private save(rules: PersonRule[]): void {
    this.people.set({ ...this.people(), rules });
  }
}
