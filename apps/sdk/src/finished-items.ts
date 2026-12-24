import { el } from './dom.js';

/** `{n}` and `{total}` are replaced. */
export const PROGRESS = { en: '{n} of {total} done', ar: 'اكتمل {n} من {total}', fr: '{n} sur {total} terminées' };

/** The bar with how much of a checklist is done. `show` gives the same in words. */
export function createBar(label: string, words: string, total: number) {
  const bar = el('div', 'bar');
  const fill = el('i');
  bar.append(fill);
  const attributes = { role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': `${total}` };
  for (const [name, value] of Object.entries(attributes)) bar.setAttribute(name, value);
  return {
    bar,
    show(count: number): string {
      const said = words.replace('{n}', `${count}`).replace('{total}', `${total}`);
      bar.setAttribute('aria-valuenow', `${count}`);
      bar.setAttribute('aria-valuetext', said);
      fill.style.width = `${(100 * count) / total}%`;
      return said;
    },
  };
}
