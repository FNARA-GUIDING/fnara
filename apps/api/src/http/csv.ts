import type { Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/**
 * Visitors choose their own traits and answers. A spreadsheet would run a text that starts like a formula, also with
 * full-width letters or after spaces. One that splits at `;` or tabs, as Excel does in many countries, starts a new
 * cell inside the text. A smiley such as `;-)` is no formula.
 */
const FORMULA = /(?<=^|[;\t\r\n])(?=[^\S\t\r\n]*[=+\-@＝＋－＠](?!\)))|^(?=[\t\r\n])/g;

/** One line, with its end. */
export function csvLine(cells: (string | number | boolean | null | undefined)[]): string {
  const line = cells.map((cell) => {
    const text = typeof cell === 'string' ? cell.replace(FORMULA, "'") : String(cell ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  });
  return `${line.join(',')}\r\n`;
}

/** Excel reads the file as UTF-8 only when it starts with this. */
export const CSV_START = '\uFEFF';

export async function sendCsv(response: Response, name: string, parts: AsyncIterable<string>): Promise<void> {
  response.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' });
  try {
    // On an error halfway this cuts the connection, so that nobody takes half a file for all of it.
    await pipeline(Readable.from(parts), response);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
    // The person stopped the download.
  }
}
