import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Guide, TranslatedLine, Update } from '@fnara/contracts';
import { ButtonModule } from 'primeng/button';
import { TextareaModule } from 'primeng/textarea';
import { CurrentWorkspace } from '../../core/workspaces/current-workspace';
import { languageName } from '../../settings/languages/language-names';
import { Badge } from '../../ui/badge/badge';
import { EmptyState } from '../../ui/empty-state/empty-state';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { DraftEditor } from '../guide-editor';
import { type LineState, type SourceLine, linesOf, linesOfUpdate, stateOf } from './translation-lines';
import { Translations } from './translations';

/** The "Languages" tab: each text of the guide or update next to its translation. */
@Component({
  selector: 'app-languages-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, ButtonModule, EmptyState, LoadState, Panel, RouterLink, TextareaModule],
  templateUrl: './languages-tab.html',
  host: { class: 'grid min-w-0 gap-5' },
})
export class LanguagesTab {
  protected readonly editor = inject<DraftEditor<Guide | Update>>(DraftEditor);
  protected readonly current = inject(CurrentWorkspace);
  protected readonly translations = inject(Translations);
  protected readonly nameOf = languageName;

  private readonly groups = computed(() => {
    const item = this.editor.item()!;
    const draft = this.editor.draft();
    return 'type' in item ? linesOf(item.type, item.id, draft as Guide['draft']) : linesOfUpdate(item.id, draft);
  });
  private readonly all = computed(() => this.groups().flatMap(({ lines }) => lines));

  /** Each language with how far it is. */
  protected readonly languages = computed(() =>
    this.translations.languages().map((language) => {
      const states = this.all().map((line) => stateOf(line, language.lines[line.key]));
      const count = (state: LineState) => states.filter((one) => one === state).length;
      return { ...language, total: states.length, translated: states.length - count('missing'), outdated: count('outdated') };
    }),
  );
  private readonly picked = signal<string | undefined>(undefined);
  protected readonly language = computed(() => this.languages().find(({ code }) => code === this.picked()) ?? this.languages()[0]);
  private readonly code = computed(() => this.language()?.code);

  protected readonly onlyOpen = signal(false);
  /** The lines that needed work when the filter was set. One that is translated now stays in sight. */
  private readonly open = linkedSignal<{ filtered: boolean; code?: string }, Set<string> | null>({
    source: () => ({ filtered: this.onlyOpen(), code: this.code() }),
    computation: ({ filtered }) => (filtered ? untracked(() => this.needWork()) : null),
  });

  /** The line under the cursor. What it was translated from stays in sight while it is rewritten. */
  private readonly focused = signal<{ key: string; was?: string } | null>(null);

  protected readonly shown = computed(() => {
    const open = this.open();
    let index = 0;
    return this.groups()
      .map(({ name, lines }) => ({
        name,
        lines: lines
          .map((line) => {
            const translated = this.language()?.lines[line.key];
            const state = stateOf(line, translated);
            const focused = this.focused();
            const was = focused?.key === line.key ? focused.was : state === 'outdated' ? translated!.source : undefined;
            return { ...line, state, was, id: `line-${index++}`, translated: translated?.text ?? '', rows: Math.min(8, Math.ceil(line.text.length / 45) + line.text.split('\n').length - 1) };
          })
          .filter(({ key }) => !open || open.has(key)),
      }))
      .filter(({ lines }) => lines.length > 0);
  });

  constructor() {
    this.translations.open();
  }

  protected pick(code: string): void {
    this.focused.set(null);
    this.picked.set(code);
  }

  protected write(line: SourceLine, text: string): void {
    this.save(line.key, { text, source: line.text });
  }

  /** The translation still fits the new text. */
  protected keep(line: SourceLine & { translated: string }, field: HTMLElement): void {
    this.save(line.key, { text: line.translated, source: line.text });
    // The button is gone now.
    field.focus();
  }

  protected focus({ key }: SourceLine, was: string | undefined): void {
    this.focused.set({ key, was });
  }

  protected blur(): void {
    this.focused.set(null);
    void this.translations.flush();
  }

  private needWork(): Set<string> {
    const lines = this.language()?.lines ?? {};
    return new Set(this.all().flatMap((line) => (stateOf(line, lines[line.key]) === 'done' ? [] : [line.key])));
  }

  private save(key: string, line: TranslatedLine): void {
    this.translations.change(this.code()!, key, line);
  }
}
