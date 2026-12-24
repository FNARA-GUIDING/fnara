import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, linkedSignal, output, signal, viewChild, type ResourceRef } from '@angular/core';
import type { AttributeDefinition, PersonRule, PersonRules } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Dialog } from '../../ui/dialog/dialog';
import { Icon } from '../../ui/icon/icon';
import { LoadState } from '../../ui/load-state/load-state';
import { OPS, needsValue, startRow, toRow, toRule, type FilterRow } from './filter-row';

/** The most that the API takes. */
const MAX_ROWS = 20;

/** Asks for rules about attributes, such as `plan is “pro”`. */
@Component({
  selector: 'app-people-filter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, Dialog, Icon, InputTextModule, LoadState],
  templateUrl: './people-filter.html',
})
export class PeopleFilter {
  readonly attributes = input.required<ResourceRef<AttributeDefinition[] | undefined>>();
  readonly rules = input.required<PersonRules>();
  readonly applied = output<PersonRules>();
  readonly closed = output<void>();

  private readonly dialog = viewChild.required(Dialog);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  protected readonly maxRows = MAX_ROWS;
  protected readonly ops = OPS;
  protected readonly needsValue = needsValue;
  /** Null: still loading. */
  protected readonly known = computed(() => {
    const all = this.attributes();
    return all.hasValue() ? all.value()! : null;
  });
  protected readonly match = linkedSignal(() => this.rules().match);
  protected readonly rows = linkedSignal<FilterRow[]>(() => {
    const [first] = this.known() ?? [];
    const rows = this.rules().rules.map(toRow);
    return rows.length || !first ? rows : [startRow(first)];
  });
  /** The rows with a value that is missing or wrong. */
  protected readonly wrong = signal<number[]>([]);

  protected typeOf(trait: string): AttributeDefinition['type'] {
    return this.known()?.find(({ name }) => name === trait)?.type ?? 'text';
  }

  protected add(): void {
    this.rows.update((rows) => [...rows, startRow(this.known()![0]!)]);
  }

  protected change(index: number, change: Partial<FilterRow>): void {
    this.wrong.set([]);
    this.rows.update((rows) => rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  }

  /** Another attribute can be of another type, so the rule starts again. */
  protected choose(index: number, name: string): void {
    this.change(index, startRow({ name, type: this.typeOf(name) }));
  }

  protected remove(index: number): void {
    this.wrong.set([]);
    this.rows.update((rows) => rows.filter((_, at) => at !== index));
  }

  protected cancel(): void {
    this.dialog().close();
  }

  protected apply(): void {
    const rules = this.rows().map((row) => toRule(row, this.typeOf(row.trait)));
    this.wrong.set(rules.flatMap((rule, index) => (rule ? [] : [index])));
    const [wrong] = this.wrong();
    if (wrong !== undefined) return this.host.querySelector<HTMLElement>(`#filter-value-${wrong}`)?.focus();
    this.applied.emit({ match: this.match(), rules: rules as PersonRule[] });
    this.dialog().close();
  }
}
