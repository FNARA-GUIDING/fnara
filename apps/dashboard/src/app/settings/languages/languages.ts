import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import type { Language, ReleaseSettings } from '@fnara/contracts';
import { languageCodeSchema } from '@fnara/contracts/schemas';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Badge } from '../../ui/badge/badge';
import { Callout } from '../../ui/callout/callout';
import { Confirm } from '../../ui/confirm/confirm';
import { LoadState } from '../../ui/load-state/load-state';
import { Panel } from '../../ui/panel/panel';
import { ReleaseSettingsStore } from '../release-settings';
import { directionOf, languageName } from './language-names';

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

  protected async add(languages: ReleaseSettings['languages']): Promise<void> {
    const field = this.field().nativeElement;
    const code = languageCodeSchema.safeParse(field.value.trim()).data;
    const known = [languages.main, ...languages.others].some((language) => language.code.toLowerCase() === code?.toLowerCase());
    this.wrong.set(!code ? 'Write a language code, like fr or pt-BR.' : known ? `${languageName(code)} is already in the list.` : null);
    if (!code || known) return field.focus();
    const added = { code, direction: directionOf(code) };
    if (await this.store.save({ languages: { ...languages, others: [...languages.others, added] } }, `${languageName(code)} added`)) field.value = '';
  }

  protected async turn(languages: ReleaseSettings['languages'], code: string, list: HTMLSelectElement): Promise<void> {
    const turned = (language: Language): Language => (language.code === code ? { ...language, direction: list.value as Language['direction'] } : language);
    const before = [languages.main, ...languages.others].find((language) => language.code === code)!.direction;
    const saved = await this.store.save({ languages: { main: turned(languages.main), others: languages.others.map(turned) } }, 'Direction saved');
    if (!saved) list.value = before;
  }

  protected async makeMain({ main, others }: ReleaseSettings['languages'], language: Language): Promise<void> {
    const name = languageName(language.code);
    const agreed = await this.confirm.ask({
      title: `Make ${name} the main language?`,
      text:
        `The texts you already wrote stay as they are, and count as ${name} from now on, also in live guides. Nothing is translated.\n\n` +
        `Translations to ${name} are no longer used. ${languageName(main.code)} becomes a translation, and starts empty unless it had texts before.`,
      action: `Make ${name} the main language`,
    });
    if (agreed) await this.store.save({ languages: { main: language, others: [main, ...others.filter(({ code }) => code !== language.code)] } }, `${name} is the main language`);
  }

  protected async remove({ main, others }: ReleaseSettings['languages'], { code }: Language): Promise<void> {
    const name = languageName(code);
    const agreed = await this.confirm.ask({
      title: `Remove ${name}?`,
      text: `All ${name} translations of your guides, articles and updates are deleted. People who read ${name} get ${languageName(main.code)} instead. This cannot be undone.`,
      action: `Remove ${name}`,
      danger: true,
    });
    if (agreed) await this.store.save({ languages: { main, others: others.filter((language) => language.code !== code) } }, `${name} removed`);
  }
}
