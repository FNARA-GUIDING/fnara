import type { Language } from '@fnara/contracts';

/** Languages that are written from right to left. */
const RIGHT_TO_LEFT = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'nqo', 'ps', 'sd', 'syr', 'ug', 'ur', 'yi']);

export const directionOf = (code: string): Language['direction'] => (RIGHT_TO_LEFT.has(code.toLowerCase().split('-')[0]!) ? 'rtl' : 'ltr');

/** `pt-BR` for `PT-br`. */
export function usualCode(code: string): string {
  try {
    return Intl.getCanonicalLocales(code)[0] ?? code;
  } catch {
    return code;
  }
}

const NAMES = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });

/** `French` for `fr`. The code itself when the browser does not know it. */
export function languageName(code: string): string {
  try {
    return NAMES.of(code) ?? code;
  } catch {
    return code;
  }
}
