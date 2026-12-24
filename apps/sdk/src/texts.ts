import type { Flow, Release } from '@fnara/contracts';
import { createReader } from './language.js';

/** The texts of a guide in the language of the reader, with `more`: the words that only its player needs. */
export function createTexts<W>(release: Release, flow: Flow, more: { [code: string]: W; en: W }) {
  const reader = createReader(release);
  const { main, language, translate } = reader;
  /** `path` as in `Translation.texts`. */
  function writeAt<E extends HTMLElement>(element: E, path: string, text: string): E {
    const translated = translate(path);
    // Read in its own language: a line without a translation may run the other way.
    if (translated === null && language !== main) Object.assign(element, { lang: main.code, dir: main.direction });
    element.textContent = translated ?? text;
    return element;
  }
  return {
    reader,
    language,
    words: { ...reader.words, ...(more[language.code.toLowerCase().split('-')[0]!] ?? more.en) },
    /** `path` goes on from the content of the flow. */
    write: <E extends HTMLElement>(element: E, path: string, text: string): E => writeAt(element, `flows.${flow.id}.content.${path}`, text),
    writeAt,
  };
}
