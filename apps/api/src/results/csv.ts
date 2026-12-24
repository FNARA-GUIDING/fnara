/** What Excel, Google Sheets and LibreOffice take for a formula, also in full-width letters and after spaces. */
const FORMULA = /^(\s*[=+\-@＝＋－＠]|[\t\r\n])/;

/** One line. People on any website write what is in here, so a value that could run as a formula gets a `'` in front. */
export const toCsv = (values: string[]): string => `${values.map((value) => `"${(FORMULA.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`).join(',')}\r\n`;
