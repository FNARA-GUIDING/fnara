/** `Dec 1, 2026`, as it is written in that language. */
export const dayOf = (iso: string, language: string) => new Date(iso).toLocaleDateString(language, { dateStyle: 'medium' });
