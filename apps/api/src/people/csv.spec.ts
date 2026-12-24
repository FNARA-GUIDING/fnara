import { csvLine } from './csv.js';

describe('csvLine', () => {
  it('quotes what would break the columns', () => {
    expect(csvLine(['a,b', 'say "hi"', 'two\nlines', 'plain', 3, true, null, undefined])).toBe('"a,b","say ""hi""","two\nlines",plain,3,true,,\r\n');
  });

  it('keeps a spreadsheet from running a text as a formula, and leaves numbers alone', () => {
    expect(csvLine(['=HYPERLINK("x")', '+1', '-1', '@a', -5])).toBe(`"'=HYPERLINK(""x"")",'+1,'-1,'@a,-5\r\n`);
  });
});
