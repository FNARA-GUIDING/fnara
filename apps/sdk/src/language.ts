import type { Language, Release } from '@fnara/contracts';

/** The words the SDK adds to a guide. Everything else comes from the release. */
interface Words {
  close: string;
  back: string;
  step: string;
  video: string;
}

const WORDS: { [code: string]: Words } = {
  en: { close: 'Close', back: 'Back', step: 'Step {n} of {total}', video: 'Video' },
  ar: { close: 'إغلاق', back: 'رجوع', step: 'الخطوة {n} من {total}', video: 'فيديو' },
  fr: { close: 'Fermer', back: 'Retour', step: 'Étape {n} sur {total}', video: 'Vidéo' },
};

export interface Reader {
  language: Language;
  words: Words;
  /** The text in the language of the reader, or null when nobody translated it. `path` as in `Translation.texts`. */
  translate(path: string): string | null;
  /** The language of the texts inside the release. */
  main: Language;
}

const base = (code: string) => code.toLowerCase().split('-')[0]!;

/** Reads a release in the language of the page, or in its main language when there is no translation for that. */
export function createReader({ languages: { main, translations } }: Release, wanted = document.documentElement.lang): Reader {
  const all = [main, ...translations];
  const language =
    all.find(({ code }) => code.toLowerCase() === wanted.toLowerCase()) ?? all.find(({ code }) => base(code) === base(wanted)) ?? main;
  const texts = 'texts' in language ? (language.texts as Record<string, string>) : undefined;
  return {
    language,
    main,
    words: WORDS[base(language.code)] ?? WORDS.en!,
    translate: (path) => (language === main ? null : (texts?.[path] ?? null)),
  };
}
