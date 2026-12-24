import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import type { Language } from '@fnara/contracts';
import { languageCodeSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Badge } from '../../ui/badge/badge';
import { Callout } from '../../ui/callout/callout';
import { Confirm } from '../../ui/confirm/confirm';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { ReleaseSettingsStore } from '../release-settings';
import { directionOf, languageName, usualCode } from './language-names';

/** The language that guides are written in, and the ones they are translated to. */
@Component({
  selector: 'app-language-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Badge, ButtonModule, Callout, InputTextModule, LoadState, Panel],
  providers: [ReleaseSettingsStore],
  templateUrl: './languages.html',
  host: { class: 'contents' },
})
export class LanguageSettings {
  private readonly confirm = inject(Confirm);
  protected readonly store = inject(ReleaseSettingsStore);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('code');

  protected readonly languages = computed(() => (this.store.settings.hasValue() ? this.store.settings.value()?.languages : undefined));
  protected readonly nameOf = languageName;
  protected readonly common = ['ar', 'de', 'en', 'es', 'fr', 'it', 'ja', 'nl', 'pt-BR', 'tr', 'zh'];
  protected readonly wrong = signal<string | null>(null);

  protected async add(): Promise<void> {
    const field = this.field().nativeElement;
    const typed = languageCodeSchema.safeParse(field.value.trim()).data;
    this.wrong.set(typed ? null : 'Write a language code, like fr or pt-BR.');
    if (!typed) return field.focus();
    const code = usualCode(typed);
    const added = await this.store.saveLanguages(({ main, others }) => {
      if (![main, ...others].some((language) => language.code.toLowerCase() === code.toLowerCase())) return { main, others: [...others, { code, direction: directionOf(code) }] };
      this.wrong.set(`${languageName(code)} is already in the list.`);
      return null;
    }, `${languageName(code)} added`);
    if (added) field.value = '';
    else field.focus();
  }

  protected async turn({ code, direction: before }: Language, list: HTMLSelectElement): Promise<void> {
    const direction = list.value as Language['direction'];
    const turned = (language: Language): Language => (language.code === code ? { ...language, direction } : language);
    const saved = await this.store.saveLanguages(
      ({ main, others }) => (this.stillThere([main, ...others], code) ? { main: turned(main), others: others.map(turned) } : this.outdated()),
      'Direction saved',
    );
    if (!saved) list.value = before;
  }

  protected async makeMain({ code }: Language, before: Language): Promise<void> {
    const name = languageName(code);
    const agreed = await this.confirm.ask({
      title: `Make ${name} the main language?`,
      text:
        `The texts you already wrote stay as they are, and count as ${name} from now on, also in live guides. Nothing is translated.\n\n` +
        `Translations to ${name} are no longer used. ${languageName(before.code)} becomes a translation, and starts empty unless it had texts before.`,
      action: `Make ${name} the main language`,
    });
    if (!agreed) return;
    await this.store.saveLanguages(({ main, others }) => {
      const language = this.stillThere(others, code);
      return language && main.code === before.code ? { main: language, others: [main, ...others.filter((other) => other !== language)] } : this.outdated();
    }, `${name} is the main language`);
  }

  protected async remove({ code }: Language, main: Language): Promise<void> {
    const name = languageName(code);
    const agreed = await this.confirm.ask({
      title: `Remove ${name}?`,
      text: `All ${name} translations of your guides, articles and updates are deleted. People who read ${name} get ${languageName(main.code)} instead. This cannot be undone.`,
      action: `Remove ${name}`,
      danger: true,
    });
    if (!agreed) return;
    await this.store.saveLanguages(
      (now) => (this.stillThere(now.others, code) ? { main: now.main, others: now.others.filter((language) => language.code !== code) } : this.outdated()),
      `${name} removed`,
    );
  }

  private stillThere(languages: Language[], code: string): Language | undefined {
    return languages.find((language) => language.code === code);
  }

  /** What was asked is no longer true, so nothing is saved. */
  private outdated(): null {
    this.store.problem.set('A teammate changed the languages in the meantime. Look at the list, then try again.');
    return null;
  }
}
