/** Visitors choose their own traits. A spreadsheet would run a text that starts like a formula. */
const FORMULA = /^[=+\-@\t\r]/;

/** One line, with its end. */
export function csvLine(cells: (string | number | boolean | null | undefined)[]): string {
  const line = cells.map((cell) => {
    const text = typeof cell === 'string' && FORMULA.test(cell) ? `'${cell}` : String(cell ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  });
  return `${line.join(',')}\r\n`;
}

/** Excel reads the file as UTF-8 only when it starts with this. */
export const CSV_START = '\uFEFF';
